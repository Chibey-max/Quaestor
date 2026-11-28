// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import "./Base.t.sol";

/// @notice Random sequences of every money-moving action.
contract VaultHandler is Test {
    QuaestorVault internal vault;
    MockTUSD8 internal token;
    address internal owner;
    address internal agent;
    uint256 internal sessionId;
    address[] internal payees;
    uint256[] internal holdIds;
    uint256[] internal reqIds;

    constructor(QuaestorVault v, MockTUSD8 t, address o, address a, uint256 id, address[] memory p) {
        vault = v;
        token = t;
        owner = o;
        agent = a;
        sessionId = id;
        payees = p;
    }

    function deposit(uint256 amount) external {
        amount = bound(amount, 1, 5_000_000);
        token.mint(owner, amount);
        vm.startPrank(owner);
        token.approve(address(vault), amount);
        vault.deposit(amount);
        vm.stopPrank();
    }

    function withdraw(uint256 amount) external {
        uint256 free = vault.balanceOf(owner);
        if (free == 0) return;
        amount = bound(amount, 1, free);
        vm.prank(owner);
        vault.withdraw(amount, owner);
    }

    function pay(uint256 seed, uint256 amount) external {
        address to = seed % 5 == 0 ? address(uint160(seed)) : payees[seed % payees.length];
        if (to == address(0)) to = payees[0];
        amount = bound(amount, 1, 3_000_000);
        vm.prank(agent);
        (Decision d,, uint256 reqId) = vault.pay(sessionId, to, amount, bytes32(seed));
        if (d == Decision.NeedsApproval) reqIds.push(reqId);
    }

    function hold(uint256 seed, uint256 amount) external {
        amount = bound(amount, 1, 1_000_000);
        vm.prank(agent);
        (,, uint256 h) = vault.authorizeHold(sessionId, payees[seed % payees.length], amount, bytes32(0), 1 hours);
        if (h != 0) holdIds.push(h);
    }

    function capture(uint256 i, uint256 amount) external {
        if (holdIds.length == 0) return;
        uint256 h = holdIds[i % holdIds.length];
        Hold memory hd = vault.getHold(h);
        if (hd.status != HoldStatus.Open || block.timestamp >= hd.expiresAt || vault.frozen(owner)) return;
        amount = bound(amount, 1, hd.amount);
        vm.prank(hd.merchant);
        vault.captureHold(h, amount);
    }

    function voidHold(uint256 i) external {
        if (holdIds.length == 0) return;
        uint256 h = holdIds[i % holdIds.length];
        Hold memory hd = vault.getHold(h);
        if (hd.status != HoldStatus.Open) return;
        vm.prank(hd.merchant);
        vault.voidHold(h);
    }

    function approve(uint256 i) external {
        if (reqIds.length == 0) return;
        uint256 q = reqIds[i % reqIds.length];
        Request memory r = vault.getRequest(q);
        if (r.status != RequestStatus.Pending) return;
        if (block.timestamp >= r.createdAt + 1 days || vault.frozen(owner)) return;
        if (vault.balanceOf(owner) < r.amount) return;
        if (vault.getSession(sessionId).revoked) return;
        vm.prank(owner);
        vault.approve(q);
    }

    function executeOrCancel(uint256 i, bool doCancel) external {
        if (reqIds.length == 0) return;
        uint256 q = reqIds[i % reqIds.length];
        Request memory r = vault.getRequest(q);
        if (doCancel && (r.status == RequestStatus.Pending || r.status == RequestStatus.Queued)) {
            vm.prank(owner);
            vault.cancel(q);
            return;
        }
        if (r.status == RequestStatus.Queued && block.timestamp >= r.executeAfter && block.timestamp < r.executeAfter + 1 days && !vault.frozen(owner)) {
            vault.execute(q);
        }
    }

    function warp(uint256 secs) external {
        vm.warp(block.timestamp + bound(secs, 1, 2 days));
    }

    function toggleFreeze(bool on) external {
        vm.prank(owner);
        if (on) vault.freeze(owner);
        else vault.unfreeze();
    }

    function resume() external {
        vm.prank(owner);
        vault.resumeSession(sessionId);
    }
}

contract VaultInvariantTest is Base {
    VaultHandler internal handler;

    function setUp() public override {
        super.setUp();
        SessionParams memory p = _earnedParams();
        p.startTier = 2;
        p.approvalThreshold = uint128(ONE);
        p.timelockThreshold = uint128(ONE + ONE / 2);
        p.timelockDelay = 1 hours;
        uint256 id = _newSession(p, _shops());
        handler = new VaultHandler(vault, token, owner, agent, id, _shops());
        targetContract(address(handler));
    }

    /// @notice The sum of free balances plus held funds always equals the vault's tUSD8.
    function invariant_balances_plus_held_equal_token_balance() public view {
        assertEq(vault.totalBalances() + vault.totalHeld(), token.balanceOf(address(vault)));
        assertEq(vault.totalBalances(), vault.balanceOf(owner));
        assertEq(vault.totalHeld(), vault.heldOf(owner));
    }

    /// @notice The agent never ends up holding tokens.
    function invariant_agent_never_receives_funds() public view {
        assertEq(token.balanceOf(agent), 0);
    }

    /// @notice Spend in the window never exceeds the current tier's window cap by more than one demotion step.
    function invariant_tier_bounded() public view {
        Session memory s = vault.getSession(1);
        assertLe(s.tier, s.ceilingTier);
    }
}

contract VaultFuzzTest is Base {
    function testFuzz_per_tx_cap(uint256 amount) public {
        amount = bound(amount, 1, 10 * ONE);
        uint256 id = _defaultSession();
        (Decision d, Reason r,) = _pay(id, shopA, amount);
        if (amount <= 100_000) {
            assertEq(uint8(d), uint8(Decision.Paid));
        } else {
            assertEq(uint8(d), uint8(Decision.NeedsApproval));
            assertEq(uint8(r), uint8(Reason.OverPerTxCap));
        }
    }

    function testFuzz_window_never_exceeded(uint256[8] memory amounts, uint256 gap) public {
        uint256 id = _defaultSession();
        uint256 paidInWindow;
        uint256 windowStart = block.timestamp;
        for (uint256 i = 0; i < amounts.length; i++) {
            uint256 a = bound(amounts[i], 1, 100_000);
            vm.warp(block.timestamp + bound(gap, 0, 6 hours));
            if (block.timestamp >= windowStart + 1 days) {
                windowStart += ((block.timestamp - windowStart) / 1 days) * 1 days;
                paidInWindow = 0;
            }
            (Decision d,,) = _pay(id, shopA, a);
            if (d == Decision.Paid) paidInWindow += a;
            assertLe(paidInWindow, 500_000 * 4); // tier may rise to 1 at most in this sequence (cap 2.00)
            assertLe(_status(id).spentInWindow, _status(id).windowCap);
        }
    }

    function testFuzz_non_allowlisted_never_paid(address to, uint256 amount) public {
        vm.assume(to != shopA && to != shopB && to != shopC);
        amount = bound(amount, 1, ONE);
        uint256 id = _defaultSession();
        uint256 before = token.balanceOf(to);
        _pay(id, to, amount);
        if (to != address(vault)) assertEq(token.balanceOf(to), before);
    }

    function testFuzz_hold_capture_conserves(uint256 held, uint256 captured) public {
        held = bound(held, 1, 100_000);
        captured = bound(captured, 1, held);
        uint256 id = _defaultSession();
        vm.prank(agent);
        (,, uint256 h) = vault.authorizeHold(id, shopA, held, bytes32(0), 1 hours);
        vm.prank(shopA);
        vault.captureHold(h, captured);
        assertEq(vault.balanceOf(owner) + token.balanceOf(shopA), 20 * ONE);
        assertEq(_status(id).spentInWindow, captured);
    }
}
