// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import {EIP712} from "@openzeppelin/contracts/utils/cryptography/EIP712.sol";
import {SignatureChecker} from "@openzeppelin/contracts/utils/cryptography/SignatureChecker.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";

import {Decision, Reason, Session} from "./QuaestorTypes.sol";

interface IQuaestorVaultForTrees {
    function pay(uint256 id, address to, uint256 amount, bytes32 ref) external returns (Decision, Reason, uint256);
    function getSession(uint256 id) external view returns (Session memory);
}

/// @title QuaestorTrees (stretch: budget trees)
/// @notice A manager ("lead") agent hands sub-agents slices of its own budget. The owner creates an ordinary
/// vault session whose agent is this contract and registers the lead key here. Every payment in the tree is
/// paid through that one vault session, so the vault's caps, allowlist, Vigil gate, strikes, circuit breaker
/// and freeze apply to the whole tree automatically, and revoking the vault session kills the whole tree.
/// On top of that each node has its own caps, allowlist and strikes; a node's spend counts against every
/// ancestor; pausing or revoking a node stops its subtree while siblings keep working.
contract QuaestorTrees is EIP712, ReentrancyGuard {
    uint8 public constant MAX_DEPTH = 3;
    /// @notice Sub-agents do one narrow job, so a single strike pauses a child node and its subtree.
    /// The root's strikes are handled by the vault session (demotion, pause after 3).
    uint8 public constant CHILD_STRIKES_TO_PAUSE = 1;
    uint64 public constant WINDOW = 1 days;

    bytes32 public constant TREE_PAY_TYPEHASH =
        keccak256("TreePay(uint256 nodeId,address to,uint256 amount,bytes32 ref,bytes32 nonce,uint256 deadline)");
    bytes32 public constant TREE_CHILD_TYPEHASH = keccak256(
        "TreeChild(uint256 parentNode,address childAgent,uint256 perTxCap,uint256 windowCap,uint256 expiresAt,bytes32 payeesHash,bytes32 nonce,uint256 deadline)"
    );
    bytes32 public constant TREE_REVOKE_TYPEHASH =
        keccak256("TreeRevoke(uint256 nodeId,uint256 byNode,bytes32 nonce,uint256 deadline)");

    struct Node {
        uint256 sessionId;
        uint256 parent; // 0 = root (the lead)
        address agent;
        uint8 depth;
        uint8 strikes;
        bool paused;
        bool revoked;
        uint64 expiresAt; // 0 = never (root only)
        uint64 windowStart;
        uint128 perTxCap; // 0 = no extra limit (root: the vault session's caps apply)
        uint128 windowCap;
        uint128 spentInWindow;
    }

    IQuaestorVaultForTrees public immutable vault;
    uint256 public nodeCount;
    mapping(uint256 => Node) internal _nodes;
    mapping(uint256 nodeId => mapping(address => bool)) public allowed;
    mapping(uint256 sessionId => uint256) public rootOf;
    mapping(address => mapping(bytes32 => bool)) public usedNonce;

    event TreeRegistered(uint256 indexed sessionId, uint256 indexed nodeId, address indexed lead);
    event NodeCreated(uint256 indexed nodeId, uint256 indexed parent, address indexed agent, uint128 perTxCap, uint128 windowCap);
    event NodePaid(uint256 indexed nodeId, address indexed to, uint256 amount, Decision decision, Reason reason);
    event NodeBlocked(uint256 indexed nodeId, address indexed to, uint256 amount, Reason reason);
    event NodeStrike(uint256 indexed nodeId, uint8 strikes, Reason reason);
    event NodePaused(uint256 indexed nodeId);
    event NodeResumed(uint256 indexed nodeId);
    event NodeRevoked(uint256 indexed nodeId, address indexed by);

    error NotSessionOwner();
    error NotTreeSession();
    error AlreadyRegistered();
    error UnknownNode();
    error BadParams();
    error BadSignature();
    error DeadlinePassed();
    error NonceUsed();
    error NotAncestor();

    constructor(IQuaestorVaultForTrees vault_) EIP712("QuaestorTrees", "1") {
        vault = vault_;
    }

    // ---------------------------------------------------------------------------------------------
    // Setup (owner)
    // ---------------------------------------------------------------------------------------------

    /// @notice The vault session's owner registers the lead key. The session's agent must be this contract.
    function registerTree(uint256 sessionId, address lead) external returns (uint256 nodeId) {
        Session memory s = vault.getSession(sessionId);
        if (s.owner != msg.sender) revert NotSessionOwner();
        if (s.agent != address(this)) revert NotTreeSession();
        if (rootOf[sessionId] != 0) revert AlreadyRegistered();
        if (lead == address(0)) revert BadParams();
        nodeId = ++nodeCount;
        Node storage n = _nodes[nodeId];
        n.sessionId = sessionId;
        n.agent = lead;
        n.windowStart = uint64(block.timestamp);
        rootOf[sessionId] = nodeId;
        emit TreeRegistered(sessionId, nodeId, lead);
    }

    function _ownerOf(uint256 nodeId) internal view returns (address) {
        return vault.getSession(_nodes[nodeId].sessionId).owner;
    }

    function resumeNode(uint256 nodeId) external {
        _node(nodeId);
        if (msg.sender != _ownerOf(nodeId)) revert NotSessionOwner();
        _nodes[nodeId].paused = false;
        _nodes[nodeId].strikes = 0;
        emit NodeResumed(nodeId);
    }

    function revokeNode(uint256 nodeId) external {
        _node(nodeId);
        if (msg.sender != _ownerOf(nodeId)) revert NotSessionOwner();
        _nodes[nodeId].revoked = true;
        emit NodeRevoked(nodeId, msg.sender);
    }

    // ---------------------------------------------------------------------------------------------
    // Agent actions (signed, relayed)
    // ---------------------------------------------------------------------------------------------

    /// @notice A node's agent carves a child out of its own budget.
    function createChild(
        uint256 parentNode,
        address childAgent,
        uint128 perTxCap,
        uint128 windowCap,
        uint64 expiresAt,
        address[] calldata payees,
        bytes32 nonce,
        uint256 deadline,
        bytes calldata sig
    ) external returns (uint256 id) {
        Node storage p = _node(parentNode);
        bytes32 structHash = keccak256(
            abi.encode(
                TREE_CHILD_TYPEHASH,
                parentNode,
                childAgent,
                perTxCap,
                windowCap,
                expiresAt,
                keccak256(abi.encodePacked(payees)),
                nonce,
                deadline
            )
        );
        _useSig(p.agent, structHash, nonce, deadline, sig);

        if (p.depth >= MAX_DEPTH || !_activeChain(parentNode)) revert BadParams();
        if (childAgent == address(0) || perTxCap == 0 || windowCap < perTxCap) revert BadParams();
        if (p.perTxCap != 0 && (perTxCap > p.perTxCap || windowCap > p.windowCap)) revert BadParams();
        if (expiresAt <= block.timestamp || (p.expiresAt != 0 && expiresAt > p.expiresAt)) revert BadParams();
        for (uint256 i = 0; i < payees.length; i++) {
            if (p.parent != 0 && !allowed[parentNode][payees[i]]) revert BadParams();
        }

        id = ++nodeCount;
        Node storage c = _nodes[id];
        c.sessionId = p.sessionId;
        c.parent = parentNode;
        c.agent = childAgent;
        c.depth = p.depth + 1;
        c.expiresAt = expiresAt;
        c.windowStart = uint64(block.timestamp);
        c.perTxCap = perTxCap;
        c.windowCap = windowCap;
        for (uint256 i = 0; i < payees.length; i++) {
            allowed[id][payees[i]] = true;
        }
        emit NodeCreated(id, parentNode, childAgent, perTxCap, windowCap);
    }

    /// @notice An ancestor's agent revokes a descendant (and with it the descendant's subtree).
    function revokeNodeWithSig(uint256 nodeId, uint256 byNode, bytes32 nonce, uint256 deadline, bytes calldata sig)
        external
    {
        _node(nodeId);
        bytes32 structHash = keccak256(abi.encode(TREE_REVOKE_TYPEHASH, nodeId, byNode, nonce, deadline));
        _useSig(_node(byNode).agent, structHash, nonce, deadline, sig);
        uint256 cur = _nodes[nodeId].parent;
        while (cur != 0 && cur != byNode) cur = _nodes[cur].parent;
        if (cur != byNode) revert NotAncestor();
        _nodes[nodeId].revoked = true;
        emit NodeRevoked(nodeId, _nodes[byNode].agent);
    }

    /// @notice Pay from a node. Node-level checks first (ancestors active, node allowlist, node and ancestor
    /// caps), then the vault's full evaluation on the tree's session. Never reverts on a policy violation.
    function pay(
        uint256 nodeId,
        address to,
        uint256 amount,
        bytes32 ref,
        bytes32 nonce,
        uint256 deadline,
        bytes calldata sig
    ) external nonReentrant returns (Decision, Reason) {
        Node storage n = _node(nodeId);
        bytes32 structHash = keccak256(abi.encode(TREE_PAY_TYPEHASH, nodeId, to, amount, ref, nonce, deadline));
        _useSig(n.agent, structHash, nonce, deadline, sig);

        Reason r = _nodeCheck(nodeId, to, amount);
        if (r != Reason.None) {
            emit NodeBlocked(nodeId, to, amount, r);
            if (r == Reason.PayeeNotAllowed) _strike(nodeId, r);
            return (Decision.Blocked, r);
        }

        (Decision d, Reason vr,) = vault.pay(n.sessionId, to, amount, ref);
        if (d == Decision.Paid) {
            uint256 cur = nodeId;
            while (cur != 0) {
                Node storage a = _nodes[cur];
                _roll(a);
                a.spentInWindow += uint128(amount);
                cur = a.parent;
            }
        } else if (vr == Reason.RiskyContract || vr == Reason.InvalidPayee || vr == Reason.PayeeNotAllowed) {
            _strike(nodeId, vr);
        }
        emit NodePaid(nodeId, to, amount, d, vr);
        return (d, vr);
    }

    // ---------------------------------------------------------------------------------------------
    // Internals
    // ---------------------------------------------------------------------------------------------

    function _node(uint256 id) internal view returns (Node storage n) {
        n = _nodes[id];
        if (n.agent == address(0)) revert UnknownNode();
    }

    function _activeChain(uint256 id) internal view returns (bool) {
        uint256 cur = id;
        while (cur != 0) {
            Node storage a = _nodes[cur];
            if (a.revoked || a.paused || (a.expiresAt != 0 && block.timestamp >= a.expiresAt)) return false;
            cur = a.parent;
        }
        return true;
    }

    function _spentNow(Node storage n) internal view returns (uint128) {
        return block.timestamp >= uint256(n.windowStart) + WINDOW ? 0 : n.spentInWindow;
    }

    function _nodeCheck(uint256 nodeId, address to, uint256 amount) internal view returns (Reason) {
        Node storage n = _nodes[nodeId];
        if (n.revoked) return Reason.Revoked;
        if (n.paused) return Reason.Paused;
        if (n.expiresAt != 0 && block.timestamp >= n.expiresAt) return Reason.Expired;
        if (!_activeChain(n.parent)) return Reason.AncestorInactive;
        if (n.parent != 0 && !allowed[nodeId][to]) return Reason.PayeeNotAllowed;
        uint256 cur = nodeId;
        while (cur != 0) {
            Node storage a = _nodes[cur];
            if (a.perTxCap != 0) {
                if (amount > a.perTxCap) return Reason.OverPerTxCap;
                if (uint256(_spentNow(a)) + amount > a.windowCap) return Reason.OverWindowCap;
            }
            cur = a.parent;
        }
        return Reason.None;
    }

    function _roll(Node storage n) internal {
        if (block.timestamp >= uint256(n.windowStart) + WINDOW) {
            n.windowStart = uint64(block.timestamp);
            n.spentInWindow = 0;
        }
    }

    function _strike(uint256 nodeId, Reason r) internal {
        Node storage n = _nodes[nodeId];
        n.strikes += 1;
        emit NodeStrike(nodeId, n.strikes, r);
        if (n.parent != 0 && n.strikes >= CHILD_STRIKES_TO_PAUSE && !n.paused) {
            n.paused = true;
            emit NodePaused(nodeId);
        }
    }

    function _useSig(address signer, bytes32 structHash, bytes32 nonce, uint256 deadline, bytes calldata sig)
        internal
    {
        if (block.timestamp > deadline) revert DeadlinePassed();
        if (usedNonce[signer][nonce]) revert NonceUsed();
        if (!SignatureChecker.isValidSignatureNow(signer, _hashTypedDataV4(structHash), sig)) revert BadSignature();
        usedNonce[signer][nonce] = true;
    }

    // ---------------------------------------------------------------------------------------------
    // Views
    // ---------------------------------------------------------------------------------------------

    function getNode(uint256 id) external view returns (Node memory) {
        return _nodes[id];
    }

    function isActive(uint256 id) external view returns (bool) {
        return _nodes[id].agent != address(0) && _activeChain(id);
    }
}
