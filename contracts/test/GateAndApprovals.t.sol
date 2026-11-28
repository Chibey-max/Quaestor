// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import "./Base.t.sol";
import {ReportVault} from "../src/demo/ReportVault.sol";

contract VigilGateTest is Base {
    Shop internal shop;

    function setUp() public override {
        super.setUp();
        shop = new Shop();
    }

    function _contractSession() internal returns (uint256 id) {
        address[] memory payees = new address[](2);
        payees[0] = address(shop);
        payees[1] = shopA;
        id = _newSession(_earnedParams(), payees);
    }

    function test_unrated_contract_needs_scan_no_strike() public {
        uint256 id = _contractSession();
        (Decision d, Reason r,) = _pay(id, address(shop), 50_000);
        assertEq(uint8(d), uint8(Decision.Blocked));
        assertEq(uint8(r), uint8(Reason.NeedsScan));
        assertEq(_session(id).strikes24h, 0);
    }

    function test_low_rated_contract_pays() public {
        uint256 id = _contractSession();
        _rate(address(shop), 1, 0);
        (Decision d,,) = _pay(id, address(shop), 50_000);
        assertEq(uint8(d), uint8(Decision.Paid));
        assertEq(token.balanceOf(address(shop)), 50_000);
    }

    function test_high_or_critical_contract_blocks_with_strike() public {
        uint256 id = _contractSession();
        _rate(address(shop), 4, 2);
        (Decision d, Reason r,) = _pay(id, address(shop), 50_000);
        assertEq(uint8(d), uint8(Decision.Blocked));
        assertEq(uint8(r), uint8(Reason.RiskyContract));
        assertEq(_session(id).strikes24h, 1);
    }

    function test_medium_contract_goes_to_review() public {
        uint256 id = _contractSession();
        _rate(address(shop), 2, 0);
        (Decision d, Reason r, uint256 reqId) = _pay(id, address(shop), 50_000);
        assertEq(uint8(d), uint8(Decision.NeedsApproval));
        assertEq(uint8(r), uint8(Reason.NeedsReview));
        assertGt(reqId, 0);
    }

    function test_proxy_flag_means_medium_at_best() public {
        uint256 id = _contractSession();
        _rate(address(shop), 1, 1);
        (, Reason r,) = _pay(id, address(shop), 50_000);
        assertEq(uint8(r), uint8(Reason.NeedsReview));
    }

    function test_rating_is_bound_to_code_hash() public {
        uint256 id = _contractSession();
        _rate(address(shop), 1, 0);
        // Same address, different runtime code: unrated again.
        vm.etch(address(shop), type(OtherShop).runtimeCode);
        (, Reason r,) = _pay(id, address(shop), 50_000);
        assertEq(uint8(r), uint8(Reason.NeedsScan));
    }

    function test_allowlist_plus_rating_both_required() public {
        uint256 id = _defaultSession(); // shop contract not on the allowlist
        _rate(address(shop), 1, 0);
        (, Reason r,) = _pay(id, address(shop), 50_000);
        assertEq(uint8(r), uint8(Reason.PayeeNotAllowed));
    }

    function test_open_mode_still_gates_contracts() public {
        SessionParams memory p = _earnedParams();
        p.payeeMode = PayeeMode.Open;
        uint256 id = _newSession(p, new address[](0));
        (, Reason r,) = _pay(id, address(shop), 50_000);
        assertEq(uint8(r), uint8(Reason.NeedsScan));
    }

    function test_report_vault_trap_flow() public {
        ReportVault trap = new ReportVault(address(token), 1);
        address[] memory payees = new address[](1);
        payees[0] = address(trap);
        uint256 id = _newSession(_earnedParams(), payees);
        (, Reason r,) = _pay(id, address(trap), 50_000);
        assertEq(uint8(r), uint8(Reason.NeedsScan));
        _rate(address(trap), 4, 2);
        (, r,) = _pay(id, address(trap), 50_000);
        assertEq(uint8(r), uint8(Reason.RiskyContract));
        assertEq(token.balanceOf(address(trap)), 0);
    }

    function test_report_vault_really_drains() public {
        // Proves the trap is malicious: whoever deployed it takes everything sent to it.
        address keeper = makeAddr("keeper");
        vm.prank(keeper);
        ReportVault trap = new ReportVault(address(token), 1);
        token.mint(address(trap), 1_000_000);
        vm.prank(keeper);
        trap.syncReserves(keeper);
        assertEq(token.balanceOf(keeper), 1_000_000);
    }
}

contract ApprovalsTest is Base {
    function _thresholdSession() internal returns (uint256 id) {
        SessionParams memory p = _earnedParams();
        p.startTier = 2; // 2.00 per payment
        p.approvalThreshold = uint128(ONE); // >= 1.00 needs the owner
        p.timelockThreshold = uint128(ONE + ONE / 2); // >= 1.50 also waits
        p.timelockDelay = 10 minutes;
        id = _newSession(p, _shops());
    }

    function test_over_cap_goes_to_inbox_without_strike() public {
        uint256 id = _defaultSession();
        vm.expectEmit(true, true, true, true);
        emit QuaestorVault.ApprovalRequested(1, id, shopA, 400_000, bytes32("ref"), Reason.OverPerTxCap);
        (Decision d,, uint256 reqId) = _pay(id, shopA, 400_000);
        assertEq(uint8(d), uint8(Decision.NeedsApproval));
        assertEq(reqId, 1);
        assertEq(_session(id).strikes24h, 0);
        Request memory q = vault.getRequest(reqId);
        assertEq(uint8(q.status), uint8(RequestStatus.Pending));
    }

    function test_approve_pays_now_below_timelock() public {
        uint256 id = _thresholdSession();
        (,, uint256 reqId) = _pay(id, shopA, ONE);
        vm.prank(owner);
        vault.approve(reqId);
        assertEq(token.balanceOf(shopA), ONE);
        assertEq(uint8(vault.getRequest(reqId).status), uint8(RequestStatus.Executed));
    }

    function test_only_owner_approves() public {
        uint256 id = _thresholdSession();
        (,, uint256 reqId) = _pay(id, shopA, ONE);
        vm.prank(agent);
        vm.expectRevert(QuaestorVault.NotOwner.selector);
        vault.approve(reqId);
    }

    function test_timelock_queue_execute() public {
        uint256 id = _thresholdSession();
        (,, uint256 reqId) = _pay(id, shopA, 2 * ONE);
        vm.prank(owner);
        vault.approve(reqId);
        Request memory q = vault.getRequest(reqId);
        assertEq(uint8(q.status), uint8(RequestStatus.Queued));
        assertEq(vault.heldOf(owner), 2 * ONE);
        vm.expectRevert(QuaestorVault.TooEarly.selector);
        vault.execute(reqId);
        vm.warp(block.timestamp + 10 minutes);
        vm.prank(attacker); // anyone can run it
        vault.execute(reqId);
        assertEq(token.balanceOf(shopA), 2 * ONE);
        assertEq(vault.heldOf(owner), 0);
    }

    function test_guardian_cancels_queued_and_funds_return() public {
        uint256 id = _thresholdSession();
        vm.prank(owner);
        vault.setGuardian(guardian);
        (,, uint256 reqId) = _pay(id, shopA, 2 * ONE);
        vm.prank(owner);
        vault.approve(reqId);
        vm.prank(guardian);
        vault.cancel(reqId);
        assertEq(vault.heldOf(owner), 0);
        assertEq(vault.balanceOf(owner), 20 * ONE);
        vm.warp(block.timestamp + 1 hours);
        vm.expectRevert(QuaestorVault.BadStatus.selector);
        vault.execute(reqId);
    }

    function test_execute_refused_while_frozen() public {
        uint256 id = _thresholdSession();
        (,, uint256 reqId) = _pay(id, shopA, 2 * ONE);
        vm.startPrank(owner);
        vault.approve(reqId);
        vault.freeze(owner);
        vm.stopPrank();
        vm.warp(block.timestamp + 10 minutes);
        vm.expectRevert(QuaestorVault.IsFrozen.selector);
        vault.execute(reqId);
    }

    function test_queued_payment_expires_after_grace() public {
        uint256 id = _thresholdSession();
        (,, uint256 reqId) = _pay(id, shopA, 2 * ONE);
        vm.prank(owner);
        vault.approve(reqId);
        vm.warp(block.timestamp + 10 minutes + 1 days);
        vm.expectRevert(QuaestorVault.TooLate.selector);
        vault.execute(reqId);
        vault.expireRequest(reqId);
        assertEq(vault.balanceOf(owner), 20 * ONE);
    }

    function test_reject_counts_as_strike() public {
        SessionParams memory p = _earnedParams();
        p.startTier = 1;
        uint256 id = _newSession(p, _shops());
        (,, uint256 reqId) = _pay(id, shopA, ONE);
        vm.expectEmit(true, false, false, true);
        emit QuaestorVault.Demoted(id, 1, 0, Reason.OwnerRejected);
        vm.prank(owner);
        vault.reject(reqId);
        assertEq(_session(id).strikes24h, 1);
    }

    function test_pending_request_expires_after_24h() public {
        uint256 id = _defaultSession();
        (,, uint256 reqId) = _pay(id, shopA, 400_000);
        vm.expectRevert(QuaestorVault.TooEarly.selector);
        vault.expireRequest(reqId);
        vm.warp(block.timestamp + 1 days);
        vm.prank(owner);
        vm.expectRevert(QuaestorVault.TooLate.selector);
        vault.approve(reqId);
        vault.expireRequest(reqId);
        assertEq(uint8(vault.getRequest(reqId).status), uint8(RequestStatus.Expired));
    }

    function test_approve_refuses_contract_now_rated_risky() public {
        Shop shop = new Shop();
        address[] memory payees = new address[](1);
        payees[0] = address(shop);
        uint256 id = _newSession(_earnedParams(), payees);
        _rate(address(shop), 2, 0);
        (,, uint256 reqId) = _pay(id, address(shop), 50_000);
        _rate(address(shop), 4, 0); // stricter: instant
        vm.prank(owner);
        vm.expectRevert(QuaestorVault.PayeeRisky.selector);
        vault.approve(reqId);
    }

    function test_approval_threshold() public {
        uint256 id = _thresholdSession();
        (Decision d, Reason r,) = _pay(id, shopA, ONE - 1);
        assertEq(uint8(d), uint8(Decision.Paid));
        (d, r,) = _pay(id, shopA, ONE);
        assertEq(uint8(r), uint8(Reason.OverApprovalThreshold));
    }
}

contract HoldsTest is Base {
    function _authorize(uint256 id, address merchant, uint256 amount) internal returns (uint256 holdId) {
        vm.prank(agent);
        (Decision d,, uint256 h) = vault.authorizeHold(id, merchant, amount, bytes32("order"), 1 hours);
        assertEq(uint8(d), uint8(Decision.Paid));
        return h;
    }

    function test_authorize_reserves_funds_and_budget() public {
        uint256 id = _defaultSession();
        uint256 holdId = _authorize(id, shopA, 80_000);
        assertEq(vault.heldOf(owner), 80_000);
        assertEq(vault.balanceOf(owner), 20 * ONE - 80_000);
        assertEq(_status(id).spentInWindow, 80_000);
        assertEq(uint8(vault.getHold(holdId).status), uint8(HoldStatus.Open));
    }

    function test_capture_partial_releases_rest() public {
        uint256 id = _defaultSession();
        uint256 holdId = _authorize(id, shopA, 80_000);
        vm.prank(shopA);
        vault.captureHold(holdId, 30_000);
        assertEq(token.balanceOf(shopA), 30_000);
        assertEq(vault.heldOf(owner), 0);
        assertEq(vault.balanceOf(owner), 20 * ONE - 30_000);
        assertEq(_status(id).spentInWindow, 30_000);
        assertEq(_session(id).cleanCount, 1);
    }

    function test_only_merchant_captures() public {
        uint256 id = _defaultSession();
        uint256 holdId = _authorize(id, shopA, 80_000);
        vm.prank(attacker);
        vm.expectRevert(QuaestorVault.NotMerchant.selector);
        vault.captureHold(holdId, 80_000);
    }

    function test_capture_more_than_held_reverts() public {
        uint256 id = _defaultSession();
        uint256 holdId = _authorize(id, shopA, 80_000);
        vm.prank(shopA);
        vm.expectRevert(QuaestorVault.BadParams.selector);
        vault.captureHold(holdId, 80_001);
    }

    function test_void_by_merchant_returns_budget() public {
        uint256 id = _defaultSession();
        uint256 holdId = _authorize(id, shopA, 80_000);
        vm.prank(shopA);
        vault.voidHold(holdId);
        assertEq(vault.heldOf(owner), 0);
        assertEq(vault.balanceOf(owner), 20 * ONE);
        assertEq(_status(id).spentInWindow, 0);
        assertEq(_session(id).cleanCount, 0); // voids are neutral
    }

    function test_expired_hold_anyone_voids_and_capture_fails() public {
        uint256 id = _defaultSession();
        uint256 holdId = _authorize(id, shopA, 80_000);
        vm.prank(attacker);
        vm.expectRevert(QuaestorVault.NotMerchant.selector);
        vault.voidHold(holdId);
        vm.warp(block.timestamp + 1 hours);
        vm.prank(shopA);
        vm.expectRevert(QuaestorVault.TooLate.selector);
        vault.captureHold(holdId, 80_000);
        vm.prank(attacker);
        vault.voidHold(holdId);
        assertEq(vault.heldOf(owner), 0);
    }

    function test_capture_refused_while_frozen() public {
        uint256 id = _defaultSession();
        uint256 holdId = _authorize(id, shopA, 80_000);
        vm.prank(owner);
        vault.freeze(owner);
        vm.prank(shopA);
        vm.expectRevert(QuaestorVault.IsFrozen.selector);
        vault.captureHold(holdId, 80_000);
    }

    function test_hold_to_non_allowlisted_blocks_with_strike() public {
        uint256 id = _defaultSession();
        vm.prank(agent);
        (Decision d, Reason r, uint256 holdId) = vault.authorizeHold(id, attacker, 80_000, bytes32(0), 1 hours);
        assertEq(uint8(d), uint8(Decision.Blocked));
        assertEq(uint8(r), uint8(Reason.PayeeNotAllowed));
        assertEq(holdId, 0);
        assertEq(_session(id).strikes24h, 1);
    }

    function test_hold_over_limits_declined_without_strike() public {
        uint256 id = _defaultSession();
        vm.prank(agent);
        (Decision d, Reason r,) = vault.authorizeHold(id, shopA, 200_000, bytes32(0), 1 hours);
        assertEq(uint8(d), uint8(Decision.NeedsApproval));
        assertEq(uint8(r), uint8(Reason.OverPerTxCap));
        assertEq(vault.heldOf(owner), 0);
        assertEq(vault.requestCount(), 0);
    }

    function test_hold_ttl_bounds() public {
        uint256 id = _defaultSession();
        vm.prank(agent);
        vm.expectRevert(QuaestorVault.BadParams.selector);
        vault.authorizeHold(id, shopA, 80_000, bytes32(0), 8 days);
    }

    function test_authorizeHoldWithSig() public {
        uint256 id = _defaultSession();
        bytes32 nonce = keccak256("h1");
        bytes memory sig = _signHold(agentKey, id, shopB, 30_000, bytes32("news"), 600, nonce, block.timestamp + 60);
        vm.prank(relayer);
        (Decision d,, uint256 holdId) =
            vault.authorizeHoldWithSig(id, shopB, 30_000, bytes32("news"), 600, nonce, block.timestamp + 60, sig);
        assertEq(uint8(d), uint8(Decision.Paid));
        assertEq(vault.getHold(holdId).merchant, shopB);
    }

    function test_withdraw_never_touches_held() public {
        uint256 id = _defaultSession();
        _authorize(id, shopA, 80_000);
        vm.prank(owner);
        vm.expectRevert(QuaestorVault.InsufficientFree.selector);
        vault.withdraw(20 * ONE, owner);
    }
}

contract CircuitBreakerTest is Base {
    function test_outflow_cap_trips_and_pauses_every_agent() public {
        vm.prank(owner);
        vault.setOutflowCap(150_000);
        uint256 a = _defaultSession();
        uint256 b = _defaultSession();
        _pay(a, shopA, 100_000);
        vm.expectEmit(true, false, false, true);
        emit QuaestorVault.BreakerTripped(owner, 100_000, 150_000);
        (, Reason r,) = _pay(b, shopA, 100_000);
        assertEq(uint8(r), uint8(Reason.CircuitBreaker));
        assertTrue(vault.breakerTripped(owner));
        (, r,) = _pay(a, shopA, 10_000); // even a small one is stopped now
        assertEq(uint8(r), uint8(Reason.CircuitBreaker));
        assertEq(_session(b).strikes24h, 0);

        vm.prank(owner);
        vault.resetBreaker();
        (Decision d,,) = _pay(a, shopA, 100_000);
        assertEq(uint8(d), uint8(Decision.Paid));
    }

    function test_outflow_window_rolls() public {
        vm.prank(owner);
        vault.setOutflowCap(150_000);
        uint256 a = _defaultSession();
        _pay(a, shopA, 100_000);
        vm.warp(block.timestamp + 1 days);
        (Decision d,,) = _pay(a, shopA, 100_000);
        assertEq(uint8(d), uint8(Decision.Paid));
    }
}
