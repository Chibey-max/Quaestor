// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import "./Base.t.sol";

contract GradusTest is Base {
    function _payN(uint256 id, address to, uint256 amount, uint256 n) internal {
        for (uint256 i = 0; i < n; i++) {
            (Decision d,,) = _pay(id, to, amount);
            assertEq(uint8(d), uint8(Decision.Paid), "payment should settle");
        }
    }

    // ---- promotion ---------------------------------------------------------------------------

    function test_promotes_after_clean_run_and_min_age() public {
        uint256 id = _defaultSession();
        vm.warp(block.timestamp + 1 hours);
        _payN(id, shopA, 20_000, 4);
        assertEq(_session(id).tier, 0);
        vm.expectEmit(true, false, false, true);
        emit QuaestorVault.Promoted(id, 0, 1);
        _pay(id, shopB, 20_000);
        assertEq(_session(id).tier, 1);
        assertEq(_session(id).cleanCount, 0);
        SessionStatus memory st = _status(id);
        assertEq(st.perTxCap, 500_000);
        assertEq(st.windowCap, 2_000_000);
    }

    function test_no_promotion_before_min_age() public {
        uint256 id = _defaultSession();
        _payN(id, shopA, 20_000, 6);
        assertEq(_session(id).tier, 0);
        assertEq(_session(id).cleanCount, 6);
        vm.warp(block.timestamp + 1 hours);
        _pay(id, shopA, 20_000); // count already past promoteAfter, age now reached
        assertEq(_session(id).tier, 1);
    }

    function test_dust_payments_do_not_count() public {
        uint256 id = _defaultSession();
        vm.warp(block.timestamp + 2 hours);
        _payN(id, shopA, 19_999, 10); // under 20% of the 0.10 cap
        assertEq(_session(id).cleanCount, 0);
        assertEq(_session(id).tier, 0);
    }

    function test_open_mode_payments_to_unlisted_payees_never_count() public {
        SessionParams memory p = _earnedParams();
        p.payeeMode = PayeeMode.Open;
        uint256 id = _newSession(p, new address[](0));
        vm.warp(block.timestamp + 2 hours);
        _payN(id, makeAddr("someone"), 50_000, 6);
        assertEq(_session(id).tier, 0);
    }

    function test_ceiling_stops_climb() public {
        SessionParams memory p = _earnedParams();
        p.speed = Speed.Demo;
        p.ceilingTier = 1;
        uint256 id = _newSession(p, _shops());
        vm.warp(block.timestamp + 61);
        _payN(id, shopA, 20_000, 3);
        assertEq(_session(id).tier, 1);
        vm.warp(block.timestamp + 61);
        _payN(id, shopA, 100_000, 5);
        assertEq(_session(id).tier, 1);
    }

    function test_demo_speed_promotes_after_three_and_sixty_seconds() public {
        uint256 id = _demoSession();
        vm.warp(block.timestamp + 60);
        _pay(id, shopA, 20_000);
        _pay(id, shopB, 30_000);
        _pay(id, shopC, 40_000);
        assertEq(_session(id).tier, 1);
    }

    function test_speed_presets() public {
        SessionParams memory p = _earnedParams();
        p.speed = Speed.Cautious;
        uint256 c = _newSession(p, _shops());
        p.speed = Speed.Fast;
        uint256 f = _newSession(p, _shops());
        (uint32 ca, uint32 cm) = vault.promotionRule(c);
        (uint32 fa, uint32 fm) = vault.promotionRule(f);
        assertEq(ca, 10);
        assertEq(cm, 2 hours);
        assertEq(fa, 3);
        assertEq(fm, 15 minutes);
    }

    function test_start_tier() public {
        SessionParams memory p = _earnedParams();
        p.startTier = 2;
        uint256 id = _newSession(p, _shops());
        assertEq(_session(id).tier, 2);
        (Decision d,,) = _pay(id, shopA, 2 * ONE);
        assertEq(uint8(d), uint8(Decision.Paid));
    }

    function test_custom_ladder() public {
        Rung[] memory rungs = new Rung[](5);
        for (uint8 i = 0; i < 5; i++) {
            rungs[i] = Rung(uint128(1_000 * (uint256(i) + 1)), uint128(10_000 * (uint256(i) + 1)), 2, 0);
        }
        vm.prank(owner);
        vault.setLadder(rungs);
        uint256 id = _defaultSession();
        (uint128 perTx, uint128 windowCap) = vault.capsOf(id);
        assertEq(perTx, 1_000);
        assertEq(windowCap, 10_000);
        _pay(id, shopA, 1_000);
        _pay(id, shopA, 1_000);
        assertEq(_session(id).tier, 1);
    }

    function test_custom_ladder_validation() public {
        Rung[] memory rungs = new Rung[](4);
        vm.prank(owner);
        vm.expectRevert(QuaestorVault.BadParams.selector);
        vault.setLadder(rungs);
    }

    function test_setTier_override_logged_and_bounded_by_ceiling() public {
        SessionParams memory p = _earnedParams();
        p.ceilingTier = 3;
        uint256 id = _newSession(p, _shops());
        vm.expectEmit(true, false, false, true);
        emit QuaestorVault.TierSet(id, 0, 3);
        vm.prank(owner);
        vault.setTier(id, 3);
        vm.prank(owner);
        vm.expectRevert(QuaestorVault.BadParams.selector);
        vault.setTier(id, 4);
    }

    // ---- strikes -----------------------------------------------------------------------------

    function test_strike_demotes_one_tier() public {
        SessionParams memory p = _earnedParams();
        p.startTier = 2;
        uint256 id = _newSession(p, _shops());
        vm.expectEmit(true, false, false, true);
        emit QuaestorVault.Demoted(id, 2, 1, Reason.PayeeNotAllowed);
        _pay(id, attacker, 50_000);
        assertEq(_session(id).tier, 1);
    }

    function test_strike_never_below_zero_and_resets_progress() public {
        uint256 id = _defaultSession();
        _payN(id, shopA, 20_000, 3);
        _pay(id, attacker, 20_000);
        assertEq(_session(id).tier, 0);
        assertEq(_session(id).cleanCount, 0);
    }

    function test_three_strikes_pause_session() public {
        uint256 id = _defaultSession();
        _pay(id, attacker, 20_000);
        _pay(id, attacker, 20_000);
        vm.expectEmit(true, false, false, true);
        emit QuaestorVault.SessionPaused(id, Reason.PayeeNotAllowed);
        _pay(id, attacker, 20_000);
        assertTrue(_session(id).paused);
        (, Reason r,) = _pay(id, shopA, 20_000);
        assertEq(uint8(r), uint8(Reason.Paused));
        vm.prank(owner);
        vault.resumeSession(id);
        (Decision d,,) = _pay(id, shopA, 20_000);
        assertEq(uint8(d), uint8(Decision.Paid));
    }

    function test_strike_window_resets_after_24h() public {
        uint256 id = _defaultSession();
        _pay(id, attacker, 20_000);
        _pay(id, attacker, 20_000);
        vm.warp(block.timestamp + 1 days);
        _pay(id, attacker, 20_000);
        assertFalse(_session(id).paused);
        assertEq(_status(id).strikes24h, 1);
    }

    function test_hijacked_agent_demoted_then_recovers_only_with_time() public {
        SessionParams memory p = _earnedParams();
        p.speed = Speed.Demo;
        uint256 id = _newSession(p, _shops());
        vm.warp(block.timestamp + 61);
        _payN(id, shopA, 20_000, 3);
        assertEq(_session(id).tier, 1);
        _pay(id, attacker, 100_000);
        assertEq(_session(id).tier, 0);
        // promotion clock restarted at the strike
        _payN(id, shopA, 20_000, 3);
        assertEq(_session(id).tier, 0);
        vm.warp(block.timestamp + 60);
        _pay(id, shopA, 20_000);
        assertEq(_session(id).tier, 1);
    }

    // ---- window ------------------------------------------------------------------------------

    function test_window_cap_then_rollover() public {
        uint256 id = _defaultSession();
        _payN(id, shopA, 100_000, 5);
        (Decision d, Reason r,) = _pay(id, shopA, 100_000);
        assertEq(uint8(d), uint8(Decision.NeedsApproval));
        assertEq(uint8(r), uint8(Reason.OverWindowCap));
        vm.warp(block.timestamp + 1 days);
        (d,,) = _pay(id, shopA, 100_000);
        assertEq(uint8(d), uint8(Decision.Paid));
        assertEq(_status(id).spentInWindow, 100_000);
    }

    // ---- modes -------------------------------------------------------------------------------

    function test_fixed_mode_never_climbs_but_still_pauses() public {
        SessionParams memory p = _earnedParams();
        p.mode = Mode.Fixed;
        p.fixedPerTxCap = 300_000;
        p.fixedWindowCap = 1_000_000;
        uint256 id = _newSession(p, _shops());
        vm.warp(block.timestamp + 2 days);
        _payN(id, shopA, 300_000, 3);
        assertEq(_session(id).tier, 0);
        (, Reason r,) = _pay(id, shopA, 300_001);
        assertEq(uint8(r), uint8(Reason.OverPerTxCap));
        _pay(id, attacker, 1);
        _pay(id, attacker, 1);
        _pay(id, attacker, 1);
        assertTrue(_session(id).paused);
    }

    function test_one_time_session_dies_after_last_use() public {
        SessionParams memory p = _earnedParams();
        p.mode = Mode.OneTime;
        p.fixedPerTxCap = uint128(2 * ONE);
        p.fixedWindowCap = uint128(2 * ONE);
        p.maxUses = 1;
        p.expiresAt = uint64(block.timestamp + 2 hours);
        uint256 id = _newSession(p, _one(shopA));
        (Decision d,,) = _pay(id, shopA, 2 * ONE);
        assertEq(uint8(d), uint8(Decision.Paid));
        (, Reason r,) = _pay(id, shopA, 1);
        assertEq(uint8(r), uint8(Reason.UsesExhausted));
        assertEq(_status(id).usesLeft, 0);
        assertFalse(_status(id).active);
    }

    // ---- task grants -------------------------------------------------------------------------

    function test_grant_spent_before_tier_caps_and_expires() public {
        uint256 id = _defaultSession(); // tier 0: 0.10 per payment
        address hotel = makeAddr("hotel");
        address[] memory gp = new address[](1);
        gp[0] = hotel;
        vm.prank(owner);
        vault.grantBudget(id, gp, uint128(5 * ONE), uint64(block.timestamp + 2 hours));

        (Decision d,,) = _pay(id, hotel, 3 * ONE);
        assertEq(uint8(d), uint8(Decision.Paid));
        assertEq(_status(id).grantRemaining, 2 * ONE);
        assertEq(_status(id).spentInWindow, 0); // grant spend leaves tier budget alone
        assertEq(_session(id).cleanCount, 0); // grant spend is neutral for Gradus

        (, Reason r,) = _pay(id, hotel, 3 * ONE); // more than the grant left: not allowlisted otherwise
        assertEq(uint8(r), uint8(Reason.PayeeNotAllowed));

        vm.prank(owner);
        vault.resumeSession(id);
        vm.warp(block.timestamp + 2 hours);
        (, r,) = _pay(id, hotel, ONE);
        assertEq(uint8(r), uint8(Reason.PayeeNotAllowed));
    }

    function test_updateSession_lowering_ceiling_demotes() public {
        SessionParams memory p = _earnedParams();
        p.startTier = 3;
        uint256 id = _newSession(p, _shops());
        vm.prank(owner);
        vault.updateSession(id, 0, 0, 0, 0, 1);
        assertEq(_session(id).tier, 1);
        assertEq(_session(id).ceilingTier, 1);
    }

    function test_lens_progress() public {
        uint256 id = _defaultSession();
        _payN(id, shopA, 20_000, 2);
        SessionStatus memory st = _status(id);
        assertEq(st.cleanCount, 2);
        assertEq(st.promoteAfter, 5);
        assertEq(st.promotionEligibleAt, _session(id).createdAt + 1 hours);
        assertTrue(st.active);
        assertEq(st.windowRemaining, 460_000);
    }
}
