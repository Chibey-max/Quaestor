// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {EIP712} from "@openzeppelin/contracts/utils/cryptography/EIP712.sol";
import {SignatureChecker} from "@openzeppelin/contracts/utils/cryptography/SignatureChecker.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";

import {IERC3009} from "./interfaces/IERC3009.sol";
import {IVigilRegistry} from "./interfaces/IVigilRegistry.sol";
import "./QuaestorTypes.sol";

/// @title QuaestorVault
/// @notice An agent wallet where AI agents earn their spending limits (Gradus) and cannot pay a
/// smart contract that Vigil has not rated. All money sits here and only moves after on-chain checks.
///
/// Design rules:
/// - A policy violation never reverts: it returns a decision, emits PaymentBlocked, records the strike,
///   and moves no money. Only malformed calls revert (bad signature, expired deadline, replayed nonce,
///   unknown session, wrong caller).
/// - No arbitrary calls: the vault only ever calls tUSD8 (transfer, transferFrom, receiveWithAuthorization),
///   reads VigilRegistry, and staticcalls an ERC-1271 agent to check a signature.
/// - Not upgradeable: no proxy, no delegatecall, immutable token, registry and checkout.
contract QuaestorVault is EIP712, ReentrancyGuard {
    using SafeERC20 for IERC20;

    // ---------------------------------------------------------------------------------------------
    // Constants
    // ---------------------------------------------------------------------------------------------

    uint8 public constant MAX_TIER = 4;
    uint64 public constant WINDOW = 1 days;
    uint64 public constant REQUEST_TTL = 1 days;
    uint64 public constant QUEUE_GRACE = 1 days;
    uint64 public constant MAX_HOLD_TTL = 7 days;
    uint8 public constant STRIKES_TO_PAUSE = 3;
    /// @notice A payment counts as clean only if it is at least 1/5 (20%) of the tier's per-payment cap.
    uint256 public constant CLEAN_DIVISOR = 5;

    uint8 internal constant FLAG_PROXY = 1;

    bytes32 public constant PAYMENT_INTENT_TYPEHASH = keccak256(
        "PaymentIntent(uint256 sessionId,address to,uint256 amount,bytes32 ref,bytes32 nonce,uint256 deadline)"
    );
    bytes32 public constant HOLD_INTENT_TYPEHASH = keccak256(
        "HoldIntent(uint256 sessionId,address merchant,uint256 amount,bytes32 ref,uint256 ttl,bytes32 nonce,uint256 deadline)"
    );

    // ---------------------------------------------------------------------------------------------
    // Immutable wiring
    // ---------------------------------------------------------------------------------------------

    IERC20 public immutable token;
    IVigilRegistry public immutable registry;
    /// @notice VigilCheckout: our own scan merchant. Exempt from the rating gate (it would otherwise need
    /// a rating to get paid for ratings), never from the allowlist or the caps.
    address public immutable checkout;

    // ---------------------------------------------------------------------------------------------
    // Storage
    // ---------------------------------------------------------------------------------------------

    mapping(address owner => uint256) public balanceOf;
    mapping(address owner => uint256) public heldOf;
    mapping(address owner => bool) public frozen;
    mapping(address owner => address) public guardianOf;

    mapping(address owner => bool) public hasCustomLadder;
    mapping(address owner => mapping(uint8 tier => Rung)) internal _ladder;

    /// @notice Vault circuit breaker: max agent outflow per 24 h across all of an owner's agents (0 = off).
    mapping(address owner => uint256) public outflowCapOf;
    mapping(address owner => uint256) public outflowSpentOf;
    mapping(address owner => uint64) public outflowWindowStartOf;
    mapping(address owner => bool) public breakerTripped;

    uint256 public sessionCount;
    mapping(uint256 id => Session) internal _sessions;
    mapping(uint256 id => mapping(address payee => bool)) public allowed;
    mapping(address owner => uint256[]) internal _ownerSessions;

    mapping(uint256 id => Grant) public grantOf;
    mapping(uint256 id => mapping(uint32 nonce => mapping(address payee => bool))) public grantPayee;

    uint256 public requestCount;
    mapping(uint256 reqId => Request) internal _requests;

    uint256 public holdCount;
    mapping(uint256 holdId => Hold) internal _holds;

    mapping(address signer => mapping(bytes32 nonce => bool)) public usedNonce;

    /// @notice Invariant: token.balanceOf(this) == totalBalances + totalHeld (plus any stray donations).
    uint256 public totalBalances;
    uint256 public totalHeld;

    // ---------------------------------------------------------------------------------------------
    // Events
    // ---------------------------------------------------------------------------------------------

    event Deposited(address indexed owner, uint256 amount);
    event Withdrawn(address indexed owner, address indexed to, uint256 amount);
    event SessionCreated(uint256 indexed id, address indexed owner, address indexed agent, Mode mode, uint8 tier);
    event SessionRevoked(uint256 indexed id);
    event SessionPaused(uint256 indexed id, Reason reason);
    event SessionResumed(uint256 indexed id);
    event SessionUpdated(uint256 indexed id);
    event AgentRotated(uint256 indexed id, address indexed oldAgent, address indexed newAgent);
    event PayeeSet(uint256 indexed id, address indexed payee, bool ok);
    event LadderSet(address indexed owner);
    event GuardianSet(address indexed owner, address indexed guardian);
    event OutflowCapSet(address indexed owner, uint256 cap);
    event BreakerTripped(address indexed owner, uint256 spent, uint256 cap);
    event BreakerReset(address indexed owner);
    event GrantIssued(uint256 indexed id, uint32 nonce, uint256 amount, uint64 expiresAt);
    event GrantPayee(uint256 indexed id, uint32 nonce, address indexed payee);

    event Paid(uint256 indexed id, address indexed to, uint256 amount, bytes32 ref, uint8 tier);
    event PaymentBlocked(uint256 indexed id, address indexed to, uint256 amount, Reason reason);
    event ApprovalRequested(
        uint256 indexed reqId, uint256 indexed id, address indexed to, uint256 amount, bytes32 ref, Reason reason
    );
    event Approved(uint256 indexed reqId);
    event Rejected(uint256 indexed reqId);
    event Queued(uint256 indexed reqId, uint64 executeAfter);
    event Executed(uint256 indexed reqId, address indexed to, uint256 amount);
    event Cancelled(uint256 indexed reqId, address indexed by);
    event RequestExpired(uint256 indexed reqId);

    event Promoted(uint256 indexed id, uint8 from, uint8 to);
    event Demoted(uint256 indexed id, uint8 from, uint8 to, Reason reason);
    event TierSet(uint256 indexed id, uint8 from, uint8 to);
    event CleanPayment(uint256 indexed id, uint32 cleanCount);

    event Frozen(address indexed owner, address indexed by);
    event Unfrozen(address indexed owner);

    event HoldAuthorized(
        uint256 indexed holdId, uint256 indexed id, address indexed merchant, uint256 amount, bytes32 ref, uint64 expiresAt
    );
    event HoldCaptured(uint256 indexed holdId, uint256 amount, uint256 released);
    event HoldVoided(uint256 indexed holdId, address indexed by);

    // ---------------------------------------------------------------------------------------------
    // Errors (malformed calls only; policy violations never revert)
    // ---------------------------------------------------------------------------------------------

    error UnknownSession();
    error NotOwner();
    error NotAgent();
    error NotOwnerOrGuardian();
    error NotMerchant();
    error BadSignature();
    error DeadlinePassed();
    error NonceUsed();
    error ZeroAmount();
    error InsufficientFree();
    error BadParams();
    error BadStatus();
    error TooEarly();
    error TooLate();
    error IsFrozen();
    error PayeeRisky();

    // ---------------------------------------------------------------------------------------------
    // Constructor
    // ---------------------------------------------------------------------------------------------

    constructor(IERC20 token_, IVigilRegistry registry_, address checkout_) EIP712("Quaestor", "1") {
        if (address(token_) == address(0) || address(registry_) == address(0)) revert BadParams();
        token = token_;
        registry = registry_;
        checkout = checkout_;
    }

    // ---------------------------------------------------------------------------------------------
    // Modifiers and small helpers
    // ---------------------------------------------------------------------------------------------

    function _session(uint256 id) internal view returns (Session storage s) {
        s = _sessions[id];
        if (s.owner == address(0)) revert UnknownSession();
    }

    function _onlyOwner(Session storage s) internal view {
        if (msg.sender != s.owner) revert NotOwner();
    }

    function _now() internal view returns (uint64) {
        return uint64(block.timestamp);
    }

    // ---------------------------------------------------------------------------------------------
    // Money in and out (owner)
    // ---------------------------------------------------------------------------------------------

    /// @notice Pull tUSD8 after an approve. Credits the amount actually received.
    function deposit(uint256 amount) external nonReentrant {
        if (amount == 0) revert ZeroAmount();
        uint256 before = token.balanceOf(address(this));
        token.safeTransferFrom(msg.sender, address(this), amount);
        _credit(msg.sender, token.balanceOf(address(this)) - before);
    }

    /// @notice Gasless deposit: anyone (the relayer) submits the owner's EIP-3009 ReceiveWithAuthorization.
    /// Only this vault can pull with it (receiveWithAuthorization requires to == msg.sender).
    function depositWithAuthorization(
        address from,
        uint256 amount,
        uint256 validAfter,
        uint256 validBefore,
        bytes32 nonce,
        uint8 v,
        bytes32 r,
        bytes32 s
    ) external nonReentrant {
        if (amount == 0) revert ZeroAmount();
        uint256 before = token.balanceOf(address(this));
        IERC3009(address(token)).receiveWithAuthorization(
            from, address(this), amount, validAfter, validBefore, nonce, v, r, s
        );
        _credit(from, token.balanceOf(address(this)) - before);
    }

    function _credit(address owner, uint256 amount) internal {
        balanceOf[owner] += amount;
        totalBalances += amount;
        emit Deposited(owner, amount);
    }

    /// @notice Always works, even when frozen. Never touches held funds.
    function withdraw(uint256 amount, address to) external nonReentrant {
        if (amount == 0) revert ZeroAmount();
        if (to == address(0)) to = msg.sender;
        if (balanceOf[msg.sender] < amount) revert InsufficientFree();
        balanceOf[msg.sender] -= amount;
        totalBalances -= amount;
        token.safeTransfer(to, amount);
        emit Withdrawn(msg.sender, to, amount);
    }

    // ---------------------------------------------------------------------------------------------
    // Owner configuration
    // ---------------------------------------------------------------------------------------------

    function setGuardian(address guardian) external {
        guardianOf[msg.sender] = guardian;
        emit GuardianSet(msg.sender, guardian);
    }

    /// @notice Optional custom ladder, exactly 5 rungs; each window cap must cover its per-payment cap.
    function setLadder(Rung[] calldata rungs) external {
        if (rungs.length != MAX_TIER + 1) revert BadParams();
        for (uint8 i = 0; i <= MAX_TIER; i++) {
            Rung calldata r = rungs[i];
            if (r.perTxCap == 0 || r.windowCap < r.perTxCap) revert BadParams();
            _ladder[msg.sender][i] = r;
        }
        hasCustomLadder[msg.sender] = true;
        emit LadderSet(msg.sender);
    }

    function setOutflowCap(uint256 cap) external {
        outflowCapOf[msg.sender] = cap;
        emit OutflowCapSet(msg.sender, cap);
    }

    /// @notice Clear a tripped circuit breaker and start a fresh 24 h outflow window.
    function resetBreaker() external {
        breakerTripped[msg.sender] = false;
        outflowSpentOf[msg.sender] = 0;
        outflowWindowStartOf[msg.sender] = _now();
        emit BreakerReset(msg.sender);
    }

    /// @notice Stop every agent of `owner` at once. Owner or guardian.
    function freeze(address owner) external {
        if (msg.sender != owner && msg.sender != guardianOf[owner]) revert NotOwnerOrGuardian();
        frozen[owner] = true;
        emit Frozen(owner, msg.sender);
    }

    function unfreeze() external {
        frozen[msg.sender] = false;
        emit Unfrozen(msg.sender);
    }

    // ---------------------------------------------------------------------------------------------
    // Sessions
    // ---------------------------------------------------------------------------------------------

    function createSession(address agent, SessionParams calldata p, address[] calldata payees)
        external
        returns (uint256 id)
    {
        if (agent == address(0) || agent == msg.sender || agent == address(this)) revert BadParams();
        if (p.ceilingTier > MAX_TIER || p.startTier > p.ceilingTier) revert BadParams();
        if (p.expiresAt != 0 && p.expiresAt <= block.timestamp) revert BadParams();
        if (p.mode != Mode.Earned) {
            if (p.fixedPerTxCap == 0 || p.fixedWindowCap < p.fixedPerTxCap) revert BadParams();
        }

        id = ++sessionCount;
        Session storage s = _sessions[id];
        s.owner = msg.sender;
        s.agent = agent;
        s.createdAt = _now();
        s.expiresAt = p.expiresAt;
        s.mode = p.mode;
        s.payeeMode = p.payeeMode;
        s.speed = p.speed;
        s.tier = p.mode == Mode.Earned ? p.startTier : 0;
        s.ceilingTier = p.mode == Mode.Earned ? p.ceilingTier : 0;
        s.approvalThreshold = p.approvalThreshold;
        s.timelockThreshold = p.timelockThreshold;
        s.timelockDelay = p.timelockDelay;
        s.fixedPerTxCap = p.fixedPerTxCap;
        s.fixedWindowCap = p.fixedWindowCap;
        s.maxUses = p.mode == Mode.OneTime ? (p.maxUses == 0 ? 1 : p.maxUses) : 0;
        s.lastPromotionAt = _now();
        s.windowStart = _now();
        s.strikeWindowStart = _now();
        _ownerSessions[msg.sender].push(id);

        _setPayees(id, payees, true);
        emit SessionCreated(id, msg.sender, agent, p.mode, s.tier);
    }

    function setPayees(uint256 id, address[] calldata payees, bool ok) external {
        _onlyOwner(_session(id));
        _setPayees(id, payees, ok);
    }

    function _setPayees(uint256 id, address[] calldata payees, bool ok) internal {
        if (payees.length == 0) return;
        for (uint256 i = 0; i < payees.length; i++) {
            allowed[id][payees[i]] = ok;
            emit PayeeSet(id, payees[i], ok);
        }
    }

    /// @notice Update thresholds, expiry and ceiling. Lowering the ceiling below the current tier demotes.
    function updateSession(
        uint256 id,
        uint128 approvalThreshold,
        uint128 timelockThreshold,
        uint32 timelockDelay,
        uint64 expiresAt,
        uint8 ceilingTier
    ) external {
        Session storage s = _session(id);
        _onlyOwner(s);
        if (ceilingTier > MAX_TIER) revert BadParams();
        s.approvalThreshold = approvalThreshold;
        s.timelockThreshold = timelockThreshold;
        s.timelockDelay = timelockDelay;
        s.expiresAt = expiresAt;
        if (s.mode == Mode.Earned) {
            s.ceilingTier = ceilingTier;
            if (s.tier > ceilingTier) {
                emit TierSet(id, s.tier, ceilingTier);
                s.tier = ceilingTier;
            }
        }
        emit SessionUpdated(id);
    }

    function revokeSession(uint256 id) external {
        Session storage s = _session(id);
        _onlyOwner(s);
        s.revoked = true;
        emit SessionRevoked(id);
    }

    /// @notice Resume a paused session and clear its strike count.
    function resumeSession(uint256 id) external {
        Session storage s = _session(id);
        _onlyOwner(s);
        s.paused = false;
        s.strikes24h = 0;
        s.strikeWindowStart = _now();
        emit SessionResumed(id);
    }

    /// @notice Manual override for agents the owner already trusts. Logged.
    function setTier(uint256 id, uint8 tier) external {
        Session storage s = _session(id);
        _onlyOwner(s);
        if (s.mode != Mode.Earned || tier > s.ceilingTier) revert BadParams();
        emit TierSet(id, s.tier, tier);
        s.tier = tier;
        s.cleanCount = 0;
        s.lastPromotionAt = _now();
    }

    /// @notice Move a session to a new key; tier and history stay, the old key is dead at once.
    function rotateAgentKey(uint256 id, address newAgent) external {
        Session storage s = _session(id);
        _onlyOwner(s);
        if (newAgent == address(0) || newAgent == s.owner || newAgent == address(this)) revert BadParams();
        emit AgentRotated(id, s.agent, newAgent);
        s.agent = newAgent;
    }

    /// @notice Task grant: temporary budget at specific payees, spent before tier caps, expires on its own.
    /// Issuing a new grant replaces the previous one.
    function grantBudget(uint256 id, address[] calldata payees, uint128 amount, uint64 expiresAt) external {
        Session storage s = _session(id);
        _onlyOwner(s);
        if (expiresAt <= block.timestamp || payees.length == 0) revert BadParams();
        Grant storage g = grantOf[id];
        g.nonce += 1;
        g.remaining = amount;
        g.expiresAt = expiresAt;
        for (uint256 i = 0; i < payees.length; i++) {
            grantPayee[id][g.nonce][payees[i]] = true;
            emit GrantPayee(id, g.nonce, payees[i]);
        }
        emit GrantIssued(id, g.nonce, amount, expiresAt);
    }

    // ---------------------------------------------------------------------------------------------
    // Ladder
    // ---------------------------------------------------------------------------------------------

    /// @notice The default ladder (tUSD8 has 6 decimals; window = 24 h).
    function defaultRung(uint8 tier) public pure returns (Rung memory) {
        if (tier == 0) return Rung(100_000, 500_000, 5, 1 hours);
        if (tier == 1) return Rung(500_000, 2_000_000, 10, 6 hours);
        if (tier == 2) return Rung(2_000_000, 10_000_000, 20, 24 hours);
        if (tier == 3) return Rung(10_000_000, 50_000_000, 40, 72 hours);
        return Rung(50_000_000, 250_000_000, 0, 0);
    }

    function rungOf(address owner, uint8 tier) public view returns (Rung memory) {
        return hasCustomLadder[owner] ? _ladder[owner][tier] : defaultRung(tier);
    }

    /// @notice promoteAfter and minAge after the session's speed preset.
    function promotionRule(uint256 id) public view returns (uint32 promoteAfter, uint32 minAge) {
        Session storage s = _sessions[id];
        Rung memory r = rungOf(s.owner, s.tier);
        if (s.speed == Speed.Cautious) return (r.promoteAfter * 2, r.minAge * 2);
        if (s.speed == Speed.Fast) return ((r.promoteAfter + 1) / 2, r.minAge / 4);
        if (s.speed == Speed.Demo) return (3, 60);
        return (r.promoteAfter, r.minAge);
    }

    function capsOf(uint256 id) public view returns (uint128 perTxCap, uint128 windowCap) {
        Session storage s = _sessions[id];
        if (s.mode == Mode.Earned) {
            Rung memory r = rungOf(s.owner, s.tier);
            return (r.perTxCap, r.windowCap);
        }
        return (s.fixedPerTxCap, s.fixedWindowCap);
    }

    // ---------------------------------------------------------------------------------------------
    // The evaluation (shared by pay, holds and the free `check` preflight)
    // ---------------------------------------------------------------------------------------------

    function _isActive(Session storage s) internal view returns (bool) {
        return !s.revoked && !s.paused && (s.expiresAt == 0 || block.timestamp < s.expiresAt)
            && (s.mode != Mode.OneTime || s.uses < s.maxUses);
    }

    function _spentNow(Session storage s) internal view returns (uint128) {
        return block.timestamp >= uint256(s.windowStart) + WINDOW ? 0 : s.spentInWindow;
    }

    function _outflowNow(address owner) internal view returns (uint256) {
        return block.timestamp >= uint256(outflowWindowStartOf[owner]) + WINDOW ? 0 : outflowSpentOf[owner];
    }

    function _grantCovers(uint256 id, address to, uint256 amount) internal view returns (bool) {
        Grant storage g = grantOf[id];
        return g.nonce != 0 && block.timestamp < g.expiresAt && amount <= g.remaining && grantPayee[id][g.nonce][to];
    }

    function _block(Reason r, bool strike) internal pure returns (Evaluation memory e) {
        e.decision = Decision.Blocked;
        e.reason = r;
        e.strike = strike;
    }

    function _review(Reason r) internal pure returns (Evaluation memory e) {
        e.decision = Decision.NeedsApproval;
        e.reason = r;
    }

    /// @notice The evaluation, in order. See the PRD: freeze and session state, payee validity, Vigil gate,
    /// allowlist, grant, caps, approval threshold, balance, circuit breaker.
    function _evaluate(uint256 id, address to, uint256 amount) internal view returns (Evaluation memory e) {
        Session storage s = _sessions[id];
        address owner = s.owner;

        // 1. Owner frozen, session revoked, paused, expired or used up: block, no strike.
        if (frozen[owner]) return _block(Reason.Frozen, false);
        if (s.revoked) return _block(Reason.Revoked, false);
        if (s.paused) return _block(Reason.Paused, false);
        if (s.expiresAt != 0 && block.timestamp >= s.expiresAt) return _block(Reason.Expired, false);
        if (s.mode == Mode.OneTime && s.uses >= s.maxUses) return _block(Reason.UsesExhausted, false);
        if (breakerTripped[owner]) return _block(Reason.CircuitBreaker, false);

        // 2. Invalid payee: block, strike.
        if (to == address(0) || to == address(this) || to == address(token) || to == s.agent) {
            return _block(Reason.InvalidPayee, true);
        }

        // 3. Vigil gate for contract payees.
        bool needsReview;
        if (to != checkout && to.code.length > 0) {
            IVigilRegistry.Rating memory rt = registry.ratingOf(to.codehash);
            if (rt.severity == 0) return _block(Reason.NeedsScan, false);
            if (rt.severity >= 3) return _block(Reason.RiskyContract, true);
            if (rt.severity == 2 || (rt.flags & FLAG_PROXY) != 0) needsReview = true;
        }

        // 4. Allowlist (a live grant for this payee also admits it).
        bool grantOk = _grantCovers(id, to, amount);
        if (s.payeeMode == PayeeMode.Allowlist && !allowed[id][to] && !grantOk) {
            return _block(Reason.PayeeNotAllowed, true);
        }
        if (needsReview) return _review(Reason.NeedsReview);

        // 5. Task grant: spent before tier caps.
        if (grantOk) {
            e.fromGrant = true;
        } else {
            // 6. Caps.
            (uint128 perTx, uint128 windowCap) = capsOf(id);
            if (amount > perTx) return _review(Reason.OverPerTxCap);
            if (uint256(_spentNow(s)) + amount > windowCap) return _review(Reason.OverWindowCap);
            // 7. Approval threshold.
            if (s.approvalThreshold != 0 && amount >= s.approvalThreshold) {
                return _review(Reason.OverApprovalThreshold);
            }
        }

        // 8. Balance.
        if (balanceOf[owner] < amount) return _block(Reason.InsufficientBalance, false);

        // 9. Vault circuit breaker across all of this owner's agents.
        uint256 cap = outflowCapOf[owner];
        if (cap != 0 && _outflowNow(owner) + amount > cap) return _block(Reason.CircuitBreaker, false);

        e.decision = Decision.Paid;
    }

    /// @notice Free preflight for agents and the UI.
    function check(uint256 id, address to, uint256 amount)
        external
        view
        returns (Decision decision, Reason reason, uint8 tier, uint256 remaining)
    {
        Session storage s = _session(id);
        Evaluation memory e = _evaluate(id, to, amount);
        (, uint128 windowCap) = capsOf(id);
        uint128 spent = _spentNow(s);
        return (e.decision, e.reason, s.tier, windowCap > spent ? windowCap - spent : 0);
    }

    // ---------------------------------------------------------------------------------------------
    // Paying
    // ---------------------------------------------------------------------------------------------

    function pay(uint256 id, address to, uint256 amount, bytes32 ref)
        external
        nonReentrant
        returns (Decision, Reason, uint256)
    {
        if (msg.sender != _session(id).agent) revert NotAgent();
        return _pay(id, to, amount, ref);
    }

    /// @notice Gasless path: the relayer submits an EIP-712 PaymentIntent signed by the session's agent key
    /// (EOA or ERC-1271 smart account). The relayer cannot change payee or amount.
    function payWithSig(
        uint256 id,
        address to,
        uint256 amount,
        bytes32 ref,
        bytes32 nonce,
        uint256 deadline,
        bytes calldata sig
    ) external nonReentrant returns (Decision, Reason, uint256) {
        bytes32 structHash = keccak256(abi.encode(PAYMENT_INTENT_TYPEHASH, id, to, amount, ref, nonce, deadline));
        _useSig(_session(id).agent, structHash, nonce, deadline, sig);
        return _pay(id, to, amount, ref);
    }

    function _useSig(address signer, bytes32 structHash, bytes32 nonce, uint256 deadline, bytes calldata sig)
        internal
    {
        if (block.timestamp > deadline) revert DeadlinePassed();
        if (usedNonce[signer][nonce]) revert NonceUsed();
        if (!SignatureChecker.isValidSignatureNow(signer, _hashTypedDataV4(structHash), sig)) revert BadSignature();
        usedNonce[signer][nonce] = true;
    }

    function _pay(uint256 id, address to, uint256 amount, bytes32 ref)
        internal
        returns (Decision, Reason, uint256 reqId)
    {
        if (amount == 0) revert ZeroAmount();
        Session storage s = _sessions[id];
        Evaluation memory e = _evaluate(id, to, amount);

        if (e.decision == Decision.Blocked) {
            _onBlocked(id, to, amount, e);
            return (e.decision, e.reason, 0);
        }
        if (e.decision == Decision.NeedsApproval) {
            reqId = ++requestCount;
            _requests[reqId] = Request({
                sessionId: id,
                to: to,
                amount: uint128(amount),
                createdAt: _now(),
                executeAfter: 0,
                status: RequestStatus.Pending,
                reason: e.reason,
                ref: ref
            });
            emit ApprovalRequested(reqId, id, to, amount, ref, e.reason);
            return (e.decision, e.reason, reqId);
        }

        _consume(id, amount, e.fromGrant);
        balanceOf[s.owner] -= amount;
        totalBalances -= amount;
        token.safeTransfer(to, amount);
        emit Paid(id, to, amount, ref, s.tier);
        if (!e.fromGrant) _maybeClean(id, to, amount);
        return (e.decision, e.reason, 0);
    }

    function _onBlocked(uint256 id, address to, uint256 amount, Evaluation memory e) internal {
        emit PaymentBlocked(id, to, amount, e.reason);
        if (e.reason == Reason.CircuitBreaker) {
            address owner = _sessions[id].owner;
            if (!breakerTripped[owner]) {
                breakerTripped[owner] = true;
                emit BreakerTripped(owner, _outflowNow(owner), outflowCapOf[owner]);
            }
        }
        if (e.strike) _strike(id, e.reason);
    }

    /// @notice Record spend against the grant or the session window, the owner's outflow window, and
    /// one-time uses.
    function _consume(uint256 id, uint256 amount, bool fromGrant) internal {
        Session storage s = _sessions[id];
        if (fromGrant) {
            grantOf[id].remaining -= uint128(amount);
        } else {
            _roll(s);
            s.spentInWindow += uint128(amount);
        }
        address owner = s.owner;
        if (block.timestamp >= uint256(outflowWindowStartOf[owner]) + WINDOW) {
            outflowWindowStartOf[owner] = _now();
            outflowSpentOf[owner] = 0;
        }
        outflowSpentOf[owner] += amount;
        if (s.mode == Mode.OneTime) s.uses += 1;
    }

    /// @notice Give window budget back when a hold is voided or partly captured in the same window.
    function _refund(uint256 id, uint256 amount, uint64 spentAt, bool fromGrant) internal {
        if (amount == 0) return;
        if (fromGrant) {
            grantOf[id].remaining += uint128(amount);
            return;
        }
        Session storage s = _sessions[id];
        _roll(s);
        if (spentAt >= s.windowStart) {
            s.spentInWindow = s.spentInWindow > amount ? s.spentInWindow - uint128(amount) : 0;
        }
    }

    /// @notice Fixed 24 h buckets from windowStart.
    function _roll(Session storage s) internal {
        if (block.timestamp >= uint256(s.windowStart) + WINDOW) {
            uint64 elapsed = _now() - s.windowStart;
            s.windowStart = _now() - (elapsed % WINDOW);
            s.spentInWindow = 0;
        }
    }

    // ---------------------------------------------------------------------------------------------
    // Gradus: clean payments, promotion, strikes
    // ---------------------------------------------------------------------------------------------

    /// @notice Clean = settled, at least 20% of the tier's per-payment cap, to an allowlisted payee.
    /// Only Earned sessions climb.
    function _maybeClean(uint256 id, address to, uint256 amount) internal {
        Session storage s = _sessions[id];
        if (s.mode != Mode.Earned || !allowed[id][to]) return;
        (uint128 perTx,) = capsOf(id);
        if (amount * CLEAN_DIVISOR < perTx) return;
        s.cleanCount += 1;
        emit CleanPayment(id, s.cleanCount);

        if (s.tier >= s.ceilingTier || s.tier >= MAX_TIER) return;
        (uint32 promoteAfter, uint32 minAge) = promotionRule(id);
        if (s.cleanCount >= promoteAfter && block.timestamp >= uint256(s.lastPromotionAt) + minAge) {
            uint8 from = s.tier;
            s.tier = from + 1;
            s.cleanCount = 0;
            s.lastPromotionAt = _now();
            emit Promoted(id, from, from + 1);
        }
    }

    /// @notice Drop one tier (Earned only), reset progress, and pause after 3 strikes in 24 h.
    function _strike(uint256 id, Reason reason) internal {
        Session storage s = _sessions[id];
        if (block.timestamp >= uint256(s.strikeWindowStart) + WINDOW) {
            s.strikes24h = 0;
            s.strikeWindowStart = _now();
        }
        s.strikes24h += 1;
        uint8 from = s.tier;
        if (s.mode == Mode.Earned && from > 0) s.tier = from - 1;
        s.cleanCount = 0;
        s.lastPromotionAt = _now();
        emit Demoted(id, from, s.tier, reason);
        if (s.strikes24h >= STRIKES_TO_PAUSE && !s.paused) {
            s.paused = true;
            emit SessionPaused(id, reason);
        }
    }

    // ---------------------------------------------------------------------------------------------
    // Approval inbox and timelock queue
    // ---------------------------------------------------------------------------------------------

    function approve(uint256 reqId) external nonReentrant {
        Request storage q = _requests[reqId];
        if (q.status != RequestStatus.Pending) revert BadStatus();
        Session storage s = _sessions[q.sessionId];
        _onlyOwner(s);
        if (block.timestamp >= uint256(q.createdAt) + REQUEST_TTL) revert TooLate();
        if (frozen[s.owner]) revert IsFrozen();
        if (s.revoked) revert BadStatus();
        _assertNotRisky(q.to);
        if (balanceOf[s.owner] < q.amount) revert InsufficientFree();

        emit Approved(reqId);
        if (s.timelockThreshold != 0 && q.amount >= s.timelockThreshold) {
            balanceOf[s.owner] -= q.amount;
            totalBalances -= q.amount;
            heldOf[s.owner] += q.amount;
            totalHeld += q.amount;
            q.status = RequestStatus.Queued;
            q.executeAfter = _now() + s.timelockDelay;
            emit Queued(reqId, q.executeAfter);
        } else {
            balanceOf[s.owner] -= q.amount;
            totalBalances -= q.amount;
            q.status = RequestStatus.Executed;
            token.safeTransfer(q.to, q.amount);
            emit Executed(reqId, q.to, q.amount);
        }
    }

    /// @notice Rejecting an agent's request counts as a strike.
    function reject(uint256 reqId) external {
        Request storage q = _requests[reqId];
        if (q.status != RequestStatus.Pending) revert BadStatus();
        _onlyOwner(_sessions[q.sessionId]);
        q.status = RequestStatus.Rejected;
        emit Rejected(reqId);
        _strike(q.sessionId, Reason.OwnerRejected);
    }

    /// @notice Anyone can run a queued payment once its timelock has passed (within a 24 h grace).
    function execute(uint256 reqId) external nonReentrant {
        Request storage q = _requests[reqId];
        if (q.status != RequestStatus.Queued) revert BadStatus();
        if (block.timestamp < q.executeAfter) revert TooEarly();
        if (block.timestamp >= uint256(q.executeAfter) + QUEUE_GRACE) revert TooLate();
        Session storage s = _sessions[q.sessionId];
        if (frozen[s.owner]) revert IsFrozen();
        if (s.revoked) revert BadStatus();
        _assertNotRisky(q.to);
        heldOf[s.owner] -= q.amount;
        totalHeld -= q.amount;
        q.status = RequestStatus.Executed;
        token.safeTransfer(q.to, q.amount);
        emit Executed(reqId, q.to, q.amount);
    }

    /// @notice Owner or guardian kills a pending or queued payment.
    function cancel(uint256 reqId) external {
        Request storage q = _requests[reqId];
        Session storage s = _sessions[q.sessionId];
        if (msg.sender != s.owner && msg.sender != guardianOf[s.owner]) revert NotOwnerOrGuardian();
        if (q.status == RequestStatus.Queued) {
            _releaseQueued(s.owner, q.amount);
        } else if (q.status != RequestStatus.Pending) {
            revert BadStatus();
        }
        q.status = RequestStatus.Cancelled;
        emit Cancelled(reqId, msg.sender);
    }

    /// @notice Anyone can expire a stale request and release any reserved funds.
    function expireRequest(uint256 reqId) external {
        Request storage q = _requests[reqId];
        if (q.status == RequestStatus.Pending) {
            if (block.timestamp < uint256(q.createdAt) + REQUEST_TTL) revert TooEarly();
        } else if (q.status == RequestStatus.Queued) {
            if (block.timestamp < uint256(q.executeAfter) + QUEUE_GRACE) revert TooEarly();
            _releaseQueued(_sessions[q.sessionId].owner, q.amount);
        } else {
            revert BadStatus();
        }
        q.status = RequestStatus.Expired;
        emit RequestExpired(reqId);
    }

    function _releaseQueued(address owner, uint256 amount) internal {
        heldOf[owner] -= amount;
        totalHeld -= amount;
        balanceOf[owner] += amount;
        totalBalances += amount;
    }

    /// @notice Owner approvals and timelocked executions still refuse a payee Vigil now rates High or Critical.
    function _assertNotRisky(address to) internal view {
        if (to != checkout && to.code.length > 0) {
            if (registry.ratingOf(to.codehash).severity >= 3) revert PayeeRisky();
        }
    }

    // ---------------------------------------------------------------------------------------------
    // Holds: authorize, capture, void (pay on delivery)
    // ---------------------------------------------------------------------------------------------

    function authorizeHold(uint256 id, address merchant, uint256 amount, bytes32 ref, uint64 ttl)
        external
        nonReentrant
        returns (Decision, Reason, uint256)
    {
        if (msg.sender != _session(id).agent) revert NotAgent();
        return _authorizeHold(id, merchant, amount, ref, ttl);
    }

    function authorizeHoldWithSig(
        uint256 id,
        address merchant,
        uint256 amount,
        bytes32 ref,
        uint64 ttl,
        bytes32 nonce,
        uint256 deadline,
        bytes calldata sig
    ) external nonReentrant returns (Decision, Reason, uint256) {
        bytes32 structHash =
            keccak256(abi.encode(HOLD_INTENT_TYPEHASH, id, merchant, amount, ref, uint256(ttl), nonce, deadline));
        _useSig(_session(id).agent, structHash, nonce, deadline, sig);
        return _authorizeHold(id, merchant, amount, ref, ttl);
    }

    /// @notice Same evaluation as pay. A hold over the agent's limits is declined (no strike): holds are
    /// for small pay-on-delivery purchases; anything bigger goes through pay and the approval inbox.
    function _authorizeHold(uint256 id, address merchant, uint256 amount, bytes32 ref, uint64 ttl)
        internal
        returns (Decision, Reason, uint256 holdId)
    {
        if (amount == 0) revert ZeroAmount();
        if (ttl == 0 || ttl > MAX_HOLD_TTL) revert BadParams();
        Session storage s = _sessions[id];
        Evaluation memory e = _evaluate(id, merchant, amount);
        if (e.decision == Decision.Blocked) {
            _onBlocked(id, merchant, amount, e);
            return (e.decision, e.reason, 0);
        }
        if (e.decision == Decision.NeedsApproval) {
            emit PaymentBlocked(id, merchant, amount, e.reason);
            return (e.decision, e.reason, 0);
        }

        _consume(id, amount, e.fromGrant);
        balanceOf[s.owner] -= amount;
        totalBalances -= amount;
        heldOf[s.owner] += amount;
        totalHeld += amount;

        holdId = ++holdCount;
        uint64 exp = _now() + ttl;
        _holds[holdId] = Hold({
            sessionId: id,
            merchant: merchant,
            amount: uint128(amount),
            createdAt: _now(),
            expiresAt: exp,
            status: HoldStatus.Open,
            fromGrant: e.fromGrant,
            ref: ref
        });
        emit HoldAuthorized(holdId, id, merchant, amount, ref, exp);
        return (Decision.Paid, Reason.None, holdId);
    }

    /// @notice Merchant takes up to the held amount and releases the rest. Refused while the owner is frozen.
    function captureHold(uint256 holdId, uint256 amount) external nonReentrant {
        Hold storage h = _holds[holdId];
        if (h.status != HoldStatus.Open) revert BadStatus();
        if (msg.sender != h.merchant) revert NotMerchant();
        if (block.timestamp >= h.expiresAt) revert TooLate();
        if (amount == 0 || amount > h.amount) revert BadParams();
        Session storage s = _sessions[h.sessionId];
        if (frozen[s.owner]) revert IsFrozen();

        uint256 released = h.amount - amount;
        h.status = HoldStatus.Captured;
        heldOf[s.owner] -= h.amount;
        totalHeld -= h.amount;
        balanceOf[s.owner] += released;
        totalBalances += released;
        _refund(h.sessionId, released, h.createdAt, h.fromGrant);
        _refundOutflow(s.owner, released, h.createdAt);

        token.safeTransfer(h.merchant, amount);
        emit HoldCaptured(holdId, amount, released);
        if (!h.fromGrant) _maybeClean(h.sessionId, h.merchant, amount);
    }

    /// @notice Merchant or owner any time; anyone after expiry. Releases everything.
    function voidHold(uint256 holdId) external nonReentrant {
        Hold storage h = _holds[holdId];
        if (h.status != HoldStatus.Open) revert BadStatus();
        Session storage s = _sessions[h.sessionId];
        if (msg.sender != h.merchant && msg.sender != s.owner && block.timestamp < h.expiresAt) revert NotMerchant();

        h.status = HoldStatus.Voided;
        heldOf[s.owner] -= h.amount;
        totalHeld -= h.amount;
        balanceOf[s.owner] += h.amount;
        totalBalances += h.amount;
        _refund(h.sessionId, h.amount, h.createdAt, h.fromGrant);
        _refundOutflow(s.owner, h.amount, h.createdAt);
        if (s.mode == Mode.OneTime && s.uses > 0) s.uses -= 1;
        emit HoldVoided(holdId, msg.sender);
    }

    function _refundOutflow(address owner, uint256 amount, uint64 spentAt) internal {
        if (amount == 0 || spentAt < outflowWindowStartOf[owner]) return;
        if (block.timestamp >= uint256(outflowWindowStartOf[owner]) + WINDOW) return;
        uint256 cur = outflowSpentOf[owner];
        outflowSpentOf[owner] = cur > amount ? cur - amount : 0;
    }

    // ---------------------------------------------------------------------------------------------
    // Views
    // ---------------------------------------------------------------------------------------------

    function getSession(uint256 id) external view returns (Session memory) {
        return _sessions[id];
    }

    function getRequest(uint256 reqId) external view returns (Request memory) {
        return _requests[reqId];
    }

    function getHold(uint256 holdId) external view returns (Hold memory) {
        return _holds[holdId];
    }

    function sessionsOf(address owner) external view returns (uint256[] memory) {
        return _ownerSessions[owner];
    }

}
