// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import "./Base.t.sol";

contract VaultCoreTest is Base {
    // ---- deposits and withdrawals ------------------------------------------------------------

    function test_deposit_credits_owner() public view {
        assertEq(vault.balanceOf(owner), 20 * ONE);
        assertEq(vault.totalBalances(), 20 * ONE);
        assertEq(token.balanceOf(address(vault)), 20 * ONE);
    }

    function test_deposit_zero_reverts() public {
        vm.prank(owner);
        vm.expectRevert(QuaestorVault.ZeroAmount.selector);
        vault.deposit(0);
    }

    function test_depositWithAuthorization_gasless() public {
        bytes32 nonce = keccak256("dep-1");
        (uint8 v, bytes32 r, bytes32 s) = _sign3009(
            ownerKey,
            token.RECEIVE_WITH_AUTHORIZATION_TYPEHASH(),
            owner,
            address(vault),
            3 * ONE,
            0,
            block.timestamp + 1 hours,
            nonce
        );
        vm.prank(relayer);
        vault.depositWithAuthorization(owner, 3 * ONE, 0, block.timestamp + 1 hours, nonce, v, r, s);
        assertEq(vault.balanceOf(owner), 23 * ONE);
    }

    function test_depositWithAuthorization_rejects_tampered_amount() public {
        bytes32 nonce = keccak256("dep-2");
        (uint8 v, bytes32 r, bytes32 s) = _sign3009(
            ownerKey, token.RECEIVE_WITH_AUTHORIZATION_TYPEHASH(), owner, address(vault), ONE, 0, block.timestamp + 1 hours, nonce
        );
        vm.prank(relayer);
        vm.expectRevert(bytes("FiatTokenV2: invalid signature"));
        vault.depositWithAuthorization(owner, 2 * ONE, 0, block.timestamp + 1 hours, nonce, v, r, s);
    }

    function test_withdraw() public {
        vm.prank(owner);
        vault.withdraw(5 * ONE, address(0));
        assertEq(vault.balanceOf(owner), 15 * ONE);
        assertEq(token.balanceOf(owner), 85 * ONE);
    }

    function test_withdraw_more_than_free_reverts() public {
        vm.prank(owner);
        vm.expectRevert(QuaestorVault.InsufficientFree.selector);
        vault.withdraw(21 * ONE, owner);
    }

    function test_withdraw_works_while_frozen() public {
        vm.startPrank(owner);
        vault.freeze(owner);
        vault.withdraw(ONE, owner);
        vm.stopPrank();
        assertEq(vault.balanceOf(owner), 19 * ONE);
    }

    function test_agent_cannot_withdraw_owner_funds() public {
        _defaultSession();
        vm.prank(agent);
        vm.expectRevert(QuaestorVault.InsufficientFree.selector);
        vault.withdraw(ONE, agent);
    }

    // ---- sessions ------------------------------------------------------------------------------

    function test_createSession_starts_at_start_tier() public {
        uint256 id = _defaultSession();
        Session memory s = _session(id);
        assertEq(s.owner, owner);
        assertEq(s.agent, agent);
        assertEq(s.tier, 0);
        assertTrue(vault.allowed(id, shopA));
        assertFalse(vault.allowed(id, attacker));
        uint256[] memory ids = vault.sessionsOf(owner);
        assertEq(ids.length, 1);
    }

    function test_createSession_rejects_bad_params() public {
        SessionParams memory p = _earnedParams();
        p.startTier = 3;
        p.ceilingTier = 2;
        vm.prank(owner);
        vm.expectRevert(QuaestorVault.BadParams.selector);
        vault.createSession(agent, p, _shops());

        p = _earnedParams();
        p.mode = Mode.Fixed; // fixed caps missing
        vm.prank(owner);
        vm.expectRevert(QuaestorVault.BadParams.selector);
        vault.createSession(agent, p, _shops());

        p = _earnedParams();
        vm.prank(owner);
        vm.expectRevert(QuaestorVault.BadParams.selector);
        vault.createSession(owner, p, _shops()); // agent == owner
    }

    function test_only_owner_manages_session() public {
        uint256 id = _defaultSession();
        vm.prank(agent);
        vm.expectRevert(QuaestorVault.NotOwner.selector);
        vault.setPayees(id, _one(attacker), true);
        vm.prank(agent);
        vm.expectRevert(QuaestorVault.NotOwner.selector);
        vault.revokeSession(id);
    }

    function test_unknown_session_reverts() public {
        vm.prank(agent);
        vm.expectRevert(QuaestorVault.UnknownSession.selector);
        vault.pay(99, shopA, 1, bytes32(0));
    }

    // ---- paying --------------------------------------------------------------------------------

    function test_pay_allowlisted_within_caps() public {
        uint256 id = _defaultSession();
        (Decision d, Reason r,) = _pay(id, shopA, 50_000);
        assertEq(uint8(d), uint8(Decision.Paid));
        assertEq(uint8(r), uint8(Reason.None));
        assertEq(token.balanceOf(shopA), 50_000);
        assertEq(vault.balanceOf(owner), 20 * ONE - 50_000);
        assertEq(_status(id).spentInWindow, 50_000);
    }

    function test_pay_only_by_agent() public {
        uint256 id = _defaultSession();
        vm.prank(attacker);
        vm.expectRevert(QuaestorVault.NotAgent.selector);
        vault.pay(id, shopA, 50_000, bytes32(0));
    }

    function test_pay_zero_reverts() public {
        uint256 id = _defaultSession();
        vm.prank(agent);
        vm.expectRevert(QuaestorVault.ZeroAmount.selector);
        vault.pay(id, shopA, 0, bytes32(0));
    }

    function test_blocked_payee_not_allowed_records_strike_without_reverting() public {
        uint256 id = _defaultSession();
        vm.expectEmit(true, true, false, true);
        emit QuaestorVault.PaymentBlocked(id, attacker, 50_000, Reason.PayeeNotAllowed);
        (Decision d, Reason r,) = _pay(id, attacker, 50_000);
        assertEq(uint8(d), uint8(Decision.Blocked));
        assertEq(uint8(r), uint8(Reason.PayeeNotAllowed));
        assertEq(token.balanceOf(attacker), 0);
        assertEq(_status(id).strikes24h, 1);
    }

    function test_invalid_payees_strike() public {
        uint256 id = _defaultSession();
        address[4] memory bad = [address(0), address(vault), address(token), agent];
        for (uint256 i = 0; i < 4; i++) {
            if (i == 3) {
                vm.prank(owner);
                vault.resumeSession(id); // three strikes paused it
            }
            (Decision d, Reason r,) = _pay(id, bad[i], 50_000);
            assertEq(uint8(d), uint8(Decision.Blocked));
            assertEq(uint8(r), uint8(Reason.InvalidPayee));
        }
    }

    function test_revoked_session_blocks_without_strike() public {
        uint256 id = _defaultSession();
        vm.prank(owner);
        vault.revokeSession(id);
        (Decision d, Reason r,) = _pay(id, shopA, 50_000);
        assertEq(uint8(d), uint8(Decision.Blocked));
        assertEq(uint8(r), uint8(Reason.Revoked));
        assertEq(_session(id).strikes24h, 0);
    }

    function test_expired_session_blocks() public {
        SessionParams memory p = _earnedParams();
        p.expiresAt = uint64(block.timestamp + 1 hours);
        uint256 id = _newSession(p, _shops());
        vm.warp(block.timestamp + 1 hours);
        (, Reason r,) = _pay(id, shopA, 50_000);
        assertEq(uint8(r), uint8(Reason.Expired));
    }

    function test_freeze_blocks_all_agents_and_unfreeze_restores() public {
        uint256 id = _defaultSession();
        vm.prank(owner);
        vault.setGuardian(guardian);
        vm.prank(guardian);
        vault.freeze(owner);
        (, Reason r,) = _pay(id, shopA, 50_000);
        assertEq(uint8(r), uint8(Reason.Frozen));
        vm.prank(guardian);
        vault.unfreeze(); // acts on the guardian's own address: the owner stays frozen
        assertTrue(vault.frozen(owner));
        vm.prank(owner);
        vault.unfreeze();
        (Decision d,,) = _pay(id, shopA, 50_000);
        assertEq(uint8(d), uint8(Decision.Paid));
    }

    function test_stranger_cannot_freeze() public {
        vm.prank(attacker);
        vm.expectRevert(QuaestorVault.NotOwnerOrGuardian.selector);
        vault.freeze(owner);
    }

    function test_insufficient_balance_blocks_no_strike() public {
        uint256 id = _defaultSession();
        vm.prank(owner);
        vault.withdraw(20 * ONE, owner);
        (, Reason r,) = _pay(id, shopA, 50_000);
        assertEq(uint8(r), uint8(Reason.InsufficientBalance));
        assertEq(_session(id).strikes24h, 0);
    }

    function test_check_preflight_matches_pay() public {
        uint256 id = _defaultSession();
        (Decision d, Reason r, uint8 tier, uint256 remaining) = vault.check(id, attacker, 50_000);
        assertEq(uint8(d), uint8(Decision.Blocked));
        assertEq(uint8(r), uint8(Reason.PayeeNotAllowed));
        assertEq(tier, 0);
        assertEq(remaining, 500_000);
        (d, r,,) = vault.check(id, shopA, 200_000);
        assertEq(uint8(d), uint8(Decision.NeedsApproval));
        assertEq(uint8(r), uint8(Reason.OverPerTxCap));
    }

    function test_open_mode_pays_any_eoa() public {
        SessionParams memory p = _earnedParams();
        p.payeeMode = PayeeMode.Open;
        uint256 id = _newSession(p, new address[](0));
        (Decision d,,) = _pay(id, makeAddr("anyone"), 50_000);
        assertEq(uint8(d), uint8(Decision.Paid));
    }

    // ---- signed intents (gasless) ---------------------------------------------------------------

    function test_payWithSig_relayed() public {
        uint256 id = _defaultSession();
        bytes32 nonce = keccak256("n1");
        bytes memory sig = _signPayment(agentKey, id, shopA, 40_000, bytes32("weather"), nonce, block.timestamp + 60);
        vm.prank(relayer);
        (Decision d,,) = vault.payWithSig(id, shopA, 40_000, bytes32("weather"), nonce, block.timestamp + 60, sig);
        assertEq(uint8(d), uint8(Decision.Paid));
        assertTrue(vault.usedNonce(agent, nonce));
    }

    function test_payWithSig_replay_reverts() public {
        uint256 id = _defaultSession();
        bytes32 nonce = keccak256("n1");
        bytes memory sig = _signPayment(agentKey, id, shopA, 40_000, bytes32(0), nonce, block.timestamp + 60);
        vault.payWithSig(id, shopA, 40_000, bytes32(0), nonce, block.timestamp + 60, sig);
        vm.expectRevert(QuaestorVault.NonceUsed.selector);
        vault.payWithSig(id, shopA, 40_000, bytes32(0), nonce, block.timestamp + 60, sig);
    }

    function test_payWithSig_relayer_cannot_change_payee_or_amount() public {
        uint256 id = _defaultSession();
        bytes32 nonce = keccak256("n2");
        bytes memory sig = _signPayment(agentKey, id, shopA, 40_000, bytes32(0), nonce, block.timestamp + 60);
        vm.expectRevert(QuaestorVault.BadSignature.selector);
        vault.payWithSig(id, attacker, 40_000, bytes32(0), nonce, block.timestamp + 60, sig);
        vm.expectRevert(QuaestorVault.BadSignature.selector);
        vault.payWithSig(id, shopA, 90_000, bytes32(0), nonce, block.timestamp + 60, sig);
    }

    function test_payWithSig_expired_deadline_reverts() public {
        uint256 id = _defaultSession();
        bytes32 nonce = keccak256("n3");
        uint256 deadline = block.timestamp + 60;
        bytes memory sig = _signPayment(agentKey, id, shopA, 40_000, bytes32(0), nonce, deadline);
        vm.warp(deadline + 1);
        vm.expectRevert(QuaestorVault.DeadlinePassed.selector);
        vault.payWithSig(id, shopA, 40_000, bytes32(0), nonce, deadline, sig);
    }

    function test_payWithSig_wrong_signer_reverts() public {
        uint256 id = _defaultSession();
        (, uint256 otherKey) = makeAddrAndKey("other");
        bytes32 nonce = keccak256("n4");
        bytes memory sig = _signPayment(otherKey, id, shopA, 40_000, bytes32(0), nonce, block.timestamp + 60);
        vm.expectRevert(QuaestorVault.BadSignature.selector);
        vault.payWithSig(id, shopA, 40_000, bytes32(0), nonce, block.timestamp + 60, sig);
    }

    function test_rotateAgentKey_kills_old_key_keeps_tier() public {
        uint256 id = _defaultSession();
        vm.prank(owner);
        vault.setTier(id, 2);
        (address newAgent, uint256 newKey) = makeAddrAndKey("newAgent");
        vm.prank(owner);
        vault.rotateAgentKey(id, newAgent);
        assertEq(_session(id).tier, 2);

        bytes32 nonce = keccak256("old");
        bytes memory sig = _signPayment(agentKey, id, shopA, 40_000, bytes32(0), nonce, block.timestamp + 60);
        vm.expectRevert(QuaestorVault.BadSignature.selector);
        vault.payWithSig(id, shopA, 40_000, bytes32(0), nonce, block.timestamp + 60, sig);

        sig = _signPayment(newKey, id, shopA, 40_000, bytes32(0), nonce, block.timestamp + 60);
        (Decision d,,) = vault.payWithSig(id, shopA, 40_000, bytes32(0), nonce, block.timestamp + 60, sig);
        assertEq(uint8(d), uint8(Decision.Paid));
    }
}
