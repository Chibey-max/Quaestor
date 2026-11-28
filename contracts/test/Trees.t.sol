// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import "./Base.t.sol";
import {QuaestorTrees, IQuaestorVaultForTrees} from "../src/QuaestorTrees.sol";

contract TreesTest is Base {
    QuaestorTrees internal trees;
    address internal lead;
    uint256 internal leadKey;
    address internal buyer;
    uint256 internal buyerKey;
    address internal summarizer;
    uint256 internal summarizerKey;
    uint256 internal sessionId;
    uint256 internal root;

    function setUp() public override {
        super.setUp();
        trees = new QuaestorTrees(IQuaestorVaultForTrees(address(vault)));
        (lead, leadKey) = makeAddrAndKey("lead");
        (buyer, buyerKey) = makeAddrAndKey("buyer");
        (summarizer, summarizerKey) = makeAddrAndKey("summarizer");
        SessionParams memory p = _earnedParams();
        p.startTier = 2;
        vm.prank(owner);
        sessionId = vault.createSession(address(trees), p, _shops());
        vm.prank(owner);
        root = trees.registerTree(sessionId, lead);
    }

    function _domain() internal view returns (bytes32) {
        return keccak256(
            abi.encode(
                keccak256("EIP712Domain(string name,string version,uint256 chainId,address verifyingContract)"),
                keccak256("QuaestorTrees"),
                keccak256("1"),
                block.chainid,
                address(trees)
            )
        );
    }

    function _sign(uint256 key, bytes32 structHash) internal view returns (bytes memory) {
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(key, keccak256(abi.encodePacked("\x19\x01", _domain(), structHash)));
        return abi.encodePacked(r, s, v);
    }

    function _child(uint256 parent, uint256 parentKey, address childAgent, uint128 perTx, uint128 window, address[] memory payees)
        internal
        returns (uint256)
    {
        bytes32 nonce = keccak256(abi.encode(childAgent, parent));
        uint64 exp = uint64(block.timestamp + 1 days);
        bytes32 sh = keccak256(
            abi.encode(
                trees.TREE_CHILD_TYPEHASH(), parent, childAgent, perTx, window, exp, keccak256(abi.encodePacked(payees)), nonce, block.timestamp + 60
            )
        );
        return trees.createChild(parent, childAgent, perTx, window, exp, payees, nonce, block.timestamp + 60, _sign(parentKey, sh));
    }

    function _treePay(uint256 nodeId, uint256 key, address to, uint256 amount, bytes32 nonce) internal returns (Decision, Reason) {
        bytes32 sh = keccak256(abi.encode(trees.TREE_PAY_TYPEHASH(), nodeId, to, amount, bytes32(0), nonce, block.timestamp + 60));
        return trees.pay(nodeId, to, amount, bytes32(0), nonce, block.timestamp + 60, _sign(key, sh));
    }

    function test_register_requires_owner_and_tree_agent() public {
        vm.prank(attacker);
        vm.expectRevert(QuaestorTrees.NotSessionOwner.selector);
        trees.registerTree(sessionId, lead);
        uint256 normal = _defaultSession();
        vm.prank(owner);
        vm.expectRevert(QuaestorTrees.NotTreeSession.selector);
        trees.registerTree(normal, lead);
    }

    function test_lead_pays_through_vault() public {
        (Decision d,) = _treePay(root, leadKey, shopA, ONE, "1");
        assertEq(uint8(d), uint8(Decision.Paid));
        assertEq(token.balanceOf(shopA), ONE);
    }

    function test_child_spend_counts_against_parent() public {
        uint256 b = _child(root, leadKey, buyer, uint128(ONE / 2), uint128(ONE), _one(shopA));
        (Decision d,) = _treePay(b, buyerKey, shopA, ONE / 2, "1");
        assertEq(uint8(d), uint8(Decision.Paid));
        assertEq(trees.getNode(root).spentInWindow, ONE / 2);
        assertEq(_status(sessionId).spentInWindow, ONE / 2);
        (, Reason r) = _treePay(b, buyerKey, shopA, ONE / 2 + 1, "2");
        assertEq(uint8(r), uint8(Reason.OverPerTxCap));
    }

    function test_child_caps_bounded_by_parent() public {
        uint256 b = _child(root, leadKey, buyer, uint128(ONE / 2), uint128(ONE), _one(shopA));
        bytes32 nonce = "big";
        uint64 exp = uint64(block.timestamp + 1 hours);
        address[] memory payees = _one(shopA);
        bytes32 sh = keccak256(
            abi.encode(trees.TREE_CHILD_TYPEHASH(), b, summarizer, uint128(ONE), uint128(ONE), exp, keccak256(abi.encodePacked(payees)), nonce, block.timestamp + 60)
        );
        bytes memory sig = _sign(buyerKey, sh);
        vm.expectRevert(QuaestorTrees.BadParams.selector);
        trees.createChild(b, summarizer, uint128(ONE), uint128(ONE), exp, payees, nonce, block.timestamp + 60, sig);
    }

    function test_injected_child_paused_sibling_keeps_working() public {
        uint256 b = _child(root, leadKey, buyer, uint128(ONE / 2), uint128(ONE), _one(shopA));
        uint256 s = _child(root, leadKey, summarizer, uint128(ONE / 2), uint128(ONE), _one(shopB));
        (Decision d, Reason r) = _treePay(s, summarizerKey, attacker, ONE / 4, "x");
        assertEq(uint8(d), uint8(Decision.Blocked));
        assertEq(uint8(r), uint8(Reason.PayeeNotAllowed));
        assertTrue(trees.getNode(s).paused);
        (, r) = _treePay(s, summarizerKey, shopB, ONE / 4, "y");
        assertEq(uint8(r), uint8(Reason.Paused));
        (d,) = _treePay(b, buyerKey, shopA, ONE / 4, "z");
        assertEq(uint8(d), uint8(Decision.Paid));
        assertEq(token.balanceOf(attacker), 0);
        assertEq(_session(sessionId).strikes24h, 0); // the vault never saw it
    }

    function test_revoking_vault_session_kills_whole_tree() public {
        uint256 b = _child(root, leadKey, buyer, uint128(ONE / 2), uint128(ONE), _one(shopA));
        vm.prank(owner);
        vault.revokeSession(sessionId);
        (Decision d, Reason r) = _treePay(b, buyerKey, shopA, ONE / 4, "1");
        assertEq(uint8(d), uint8(Decision.Blocked));
        assertEq(uint8(r), uint8(Reason.Revoked));
    }

    function test_revoked_ancestor_blocks_descendants() public {
        uint256 b = _child(root, leadKey, buyer, uint128(ONE / 2), uint128(ONE), _one(shopA));
        uint256 g = _child(b, buyerKey, summarizer, uint128(ONE / 4), uint128(ONE / 2), _one(shopA));
        bytes32 sh = keccak256(abi.encode(trees.TREE_REVOKE_TYPEHASH(), b, root, bytes32("rv"), block.timestamp + 60));
        trees.revokeNodeWithSig(b, root, "rv", block.timestamp + 60, _sign(leadKey, sh));
        (, Reason r) = _treePay(g, summarizerKey, shopA, ONE / 8, "1");
        assertEq(uint8(r), uint8(Reason.AncestorInactive));
    }

    function test_non_ancestor_cannot_revoke() public {
        uint256 b = _child(root, leadKey, buyer, uint128(ONE / 2), uint128(ONE), _one(shopA));
        uint256 s = _child(root, leadKey, summarizer, uint128(ONE / 2), uint128(ONE), _one(shopB));
        bytes32 sh = keccak256(abi.encode(trees.TREE_REVOKE_TYPEHASH(), b, s, bytes32("rv"), block.timestamp + 60));
        bytes memory sig = _sign(summarizerKey, sh);
        vm.expectRevert(QuaestorTrees.NotAncestor.selector);
        trees.revokeNodeWithSig(b, s, "rv", block.timestamp + 60, sig);
    }

    function test_max_depth() public {
        (address a2, uint256 k2) = makeAddrAndKey("d2");
        (address a3, uint256 k3) = makeAddrAndKey("d3");
        (address a4,) = makeAddrAndKey("d4");
        uint256 n1 = _child(root, leadKey, buyer, uint128(ONE / 2), uint128(ONE), _one(shopA));
        uint256 n2 = _child(n1, buyerKey, a2, uint128(ONE / 4), uint128(ONE / 2), _one(shopA));
        uint256 n3 = _child(n2, k2, a3, uint128(ONE / 8), uint128(ONE / 4), _one(shopA));
        bytes32 nonce = "deep";
        uint64 exp = uint64(block.timestamp + 1 hours);
        address[] memory payees = _one(shopA);
        bytes32 sh = keccak256(
            abi.encode(trees.TREE_CHILD_TYPEHASH(), n3, a4, uint128(1), uint128(1), exp, keccak256(abi.encodePacked(payees)), nonce, block.timestamp + 60)
        );
        bytes memory sig = _sign(k3, sh);
        vm.expectRevert(QuaestorTrees.BadParams.selector);
        trees.createChild(n3, a4, 1, 1, exp, payees, nonce, block.timestamp + 60, sig);
    }
}
