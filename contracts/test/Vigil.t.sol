// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import "./Base.t.sol";

contract VigilRegistryTest is Base {
    Shop internal shop;

    function setUp() public override {
        super.setUp();
        shop = new Shop();
    }

    function test_record_by_scanner() public {
        vm.expectEmit(true, true, false, true);
        emit VigilRegistry.Rated(address(shop).codehash, address(shop), 3, 2, keccak256("r"), scanner);
        vm.prank(scanner);
        registry.recordAddress(address(shop), 3, 2, keccak256("r"));
        IVigilRegistry.Rating memory r = registry.ratingOfAddress(address(shop));
        assertEq(r.severity, 3);
        assertEq(r.flags, 2);
        assertEq(r.scanner, scanner);
        assertEq(registry.ratedCount(), 1);
    }

    function test_non_scanner_cannot_record() public {
        vm.prank(attacker);
        vm.expectRevert(VigilRegistry.NotScanner.selector);
        registry.recordAddress(address(shop), 1, 0, bytes32(0));
    }

    function test_bad_severity_reverts() public {
        vm.prank(scanner);
        vm.expectRevert(VigilRegistry.BadSeverity.selector);
        registry.record(keccak256("x"), 5, 0, bytes32(0));
        vm.prank(scanner);
        vm.expectRevert(VigilRegistry.BadSeverity.selector);
        registry.record(keccak256("x"), 0, 0, bytes32(0));
    }

    function test_record_address_requires_code() public {
        vm.prank(scanner);
        vm.expectRevert(VigilRegistry.NoCode.selector);
        registry.recordAddress(attacker, 1, 0, bytes32(0));
    }

    function test_stricter_rating_is_instant() public {
        _rate(address(shop), 1, 0);
        _rate(address(shop), 4, 0);
        assertEq(registry.ratingOfAddress(address(shop)).severity, 4);
    }

    function test_downgrade_waits_24h_then_finalizes() public {
        _rate(address(shop), 4, 0);
        _rate(address(shop), 1, 0);
        assertEq(registry.ratingOfAddress(address(shop)).severity, 4);
        vm.expectRevert(VigilRegistry.TooEarly.selector);
        registry.finalizeDowngrade(address(shop).codehash);
        vm.warp(block.timestamp + 24 hours);
        registry.finalizeDowngrade(address(shop).codehash);
        assertEq(registry.ratingOfAddress(address(shop)).severity, 1);
    }

    function test_admin_vetoes_downgrade() public {
        _rate(address(shop), 4, 0);
        _rate(address(shop), 1, 0);
        vm.prank(admin);
        registry.vetoDowngrade(address(shop).codehash);
        vm.warp(block.timestamp + 24 hours);
        vm.expectRevert(VigilRegistry.NoPending.selector);
        registry.finalizeDowngrade(address(shop).codehash);
        assertEq(registry.ratingOfAddress(address(shop)).severity, 4);
    }

    function test_dropping_proxy_flag_is_a_downgrade() public {
        _rate(address(shop), 1, 1);
        _rate(address(shop), 1, 0);
        assertEq(registry.ratingOfAddress(address(shop)).flags, 1);
        assertGt(registry.pendingOf(address(shop).codehash).effectiveAt, 0);
    }

    function test_stricter_rating_clears_pending_downgrade() public {
        _rate(address(shop), 3, 0);
        _rate(address(shop), 1, 0);
        _rate(address(shop), 4, 0);
        assertEq(registry.pendingOf(address(shop).codehash).effectiveAt, 0);
    }

    function test_scanner_rotation_by_admin_only() public {
        vm.prank(attacker);
        vm.expectRevert();
        registry.setScanner(attacker, true);
        vm.prank(admin);
        registry.setScanner(scanner, false);
        vm.prank(scanner);
        vm.expectRevert(VigilRegistry.NotScanner.selector);
        registry.recordAddress(address(shop), 1, 0, bytes32(0));
    }
}

contract VigilCheckoutTest is Base {
    Shop internal target;
    address internal payer;
    uint256 internal payerKey;

    function setUp() public override {
        super.setUp();
        target = new Shop();
        (payer, payerKey) = makeAddrAndKey("payer");
        token.mint(payer, ONE);
    }

    function _sigFor(bytes32 scanId, uint256 value, uint256 validBefore)
        internal
        view
        returns (uint8 v, bytes32 r, bytes32 s)
    {
        return _sign3009(
            payerKey,
            token.RECEIVE_WITH_AUTHORIZATION_TYPEHASH(),
            payer,
            address(checkout),
            value,
            0,
            validBefore,
            checkout.nonceFor(scanId)
        );
    }

    function test_capture_after_rating() public {
        bytes32 scanId = keccak256("scan-1");
        uint256 vb = block.timestamp + 15 minutes;
        (uint8 v, bytes32 r, bytes32 s) = _sigFor(scanId, SCAN_PRICE, vb);
        _rate(address(target), 2, 0);
        vm.prank(scanner);
        checkout.captureScan(scanId, address(target).codehash, payer, SCAN_PRICE, 0, vb, v, r, s);
        assertEq(token.balanceOf(treasury), SCAN_PRICE);
        assertTrue(checkout.scanPaid(scanId));
        assertEq(checkout.scansPaid(), 1);
    }

    function test_no_capture_before_rating() public {
        bytes32 scanId = keccak256("scan-2");
        uint256 vb = block.timestamp + 15 minutes;
        (uint8 v, bytes32 r, bytes32 s) = _sigFor(scanId, SCAN_PRICE, vb);
        vm.prank(scanner);
        vm.expectRevert(VigilCheckout.NotRated.selector);
        checkout.captureScan(scanId, address(target).codehash, payer, SCAN_PRICE, 0, vb, v, r, s);
    }

    function test_signature_bound_to_scan_id() public {
        bytes32 scanId = keccak256("scan-3");
        uint256 vb = block.timestamp + 15 minutes;
        (uint8 v, bytes32 r, bytes32 s) = _sigFor(scanId, SCAN_PRICE, vb);
        _rate(address(target), 1, 0);
        vm.prank(scanner);
        vm.expectRevert(bytes("FiatTokenV2: invalid signature"));
        checkout.captureScan(keccak256("other"), address(target).codehash, payer, SCAN_PRICE, 0, vb, v, r, s);
    }

    function test_front_runner_cannot_use_authorization() public {
        bytes32 scanId = keccak256("scan-4");
        uint256 vb = block.timestamp + 15 minutes;
        (uint8 v, bytes32 r, bytes32 s) = _sigFor(scanId, SCAN_PRICE, vb);
        bytes32 nonce = checkout.nonceFor(scanId);
        vm.prank(attacker);
        vm.expectRevert(bytes("FiatTokenV2: caller must be the payee"));
        token.receiveWithAuthorization(payer, address(checkout), SCAN_PRICE, 0, vb, nonce, v, r, s);
    }

    function test_only_scanner_captures_and_no_double_pay() public {
        bytes32 scanId = keccak256("scan-5");
        uint256 vb = block.timestamp + 15 minutes;
        (uint8 v, bytes32 r, bytes32 s) = _sigFor(scanId, SCAN_PRICE, vb);
        _rate(address(target), 1, 0);
        vm.prank(attacker);
        vm.expectRevert(VigilCheckout.NotScanner.selector);
        checkout.captureScan(scanId, address(target).codehash, payer, SCAN_PRICE, 0, vb, v, r, s);
        vm.prank(scanner);
        checkout.captureScan(scanId, address(target).codehash, payer, SCAN_PRICE, 0, vb, v, r, s);
        vm.prank(scanner);
        vm.expectRevert(VigilCheckout.AlreadyPaid.selector);
        checkout.captureScan(scanId, address(target).codehash, payer, SCAN_PRICE, 0, vb, v, r, s);
    }

    function test_underpaid_reverts() public {
        bytes32 scanId = keccak256("scan-6");
        uint256 vb = block.timestamp + 15 minutes;
        (uint8 v, bytes32 r, bytes32 s) = _sigFor(scanId, SCAN_PRICE - 1, vb);
        _rate(address(target), 1, 0);
        vm.prank(scanner);
        vm.expectRevert(VigilCheckout.Underpaid.selector);
        checkout.captureScan(scanId, address(target).codehash, payer, SCAN_PRICE - 1, 0, vb, v, r, s);
    }

    function _agentScanHold(bytes32 scanId) internal returns (uint256 id, uint256 holdId) {
        address[] memory payees = new address[](1);
        payees[0] = address(checkout);
        id = _newSession(_earnedParams(), payees);
        vm.prank(agent);
        (Decision d,, uint256 h) = vault.authorizeHold(id, address(checkout), SCAN_PRICE, scanId, 15 minutes);
        assertEq(uint8(d), uint8(Decision.Paid), "checkout is exempt from the rating gate");
        holdId = h;
    }

    function test_agent_scan_capture() public {
        bytes32 scanId = keccak256("agent-scan");
        (, uint256 holdId) = _agentScanHold(scanId);
        _rate(address(target), 4, 2);
        vm.prank(scanner);
        checkout.captureAgentScan(holdId, scanId, address(target).codehash);
        assertEq(token.balanceOf(treasury), SCAN_PRICE);
        assertEq(vault.heldOf(owner), 0);
        assertEq(uint8(vault.getHold(holdId).status), uint8(HoldStatus.Captured));
    }

    function test_agent_scan_hold_must_match_scan() public {
        bytes32 scanId = keccak256("agent-scan");
        (, uint256 holdId) = _agentScanHold(scanId);
        _rate(address(target), 1, 0);
        vm.prank(scanner);
        vm.expectRevert(VigilCheckout.BadHold.selector);
        checkout.captureAgentScan(holdId, keccak256("different"), address(target).codehash);
    }

    function test_failed_agent_scan_voids_hold() public {
        bytes32 scanId = keccak256("agent-scan-fail");
        (uint256 id, uint256 holdId) = _agentScanHold(scanId);
        vm.prank(scanner);
        checkout.voidAgentScan(holdId);
        assertEq(vault.heldOf(owner), 0);
        assertEq(vault.balanceOf(owner), 20 * ONE);
        assertEq(_status(id).spentInWindow, 0);
    }

    function test_set_vault_once() public {
        vm.prank(admin);
        vm.expectRevert(VigilCheckout.VaultAlreadySet.selector);
        checkout.setVault(attacker);
    }
}
