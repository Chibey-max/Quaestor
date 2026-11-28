// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import {Ownable, Ownable2Step} from "@openzeppelin/contracts/access/Ownable2Step.sol";
import {IVigilRegistry} from "./interfaces/IVigilRegistry.sol";

/// @title VigilRegistry
/// @notice On-chain contract risk ratings, keyed by the exact runtime code hash. Any code change means
/// unrated again. Stricter ratings apply at once; a looser rating (for example Critical to Low, or dropping
/// the proxy or injection flag) waits 24 h and can be vetoed by the registry admin.
contract VigilRegistry is IVigilRegistry, Ownable2Step {
    uint8 public constant LOW = 1;
    uint8 public constant MEDIUM = 2;
    uint8 public constant HIGH = 3;
    uint8 public constant CRITICAL = 4;

    uint8 public constant FLAG_PROXY = 1;
    uint8 public constant FLAG_INJECTION = 2;
    uint8 public constant FLAG_BYTECODE_ONLY = 4;
    uint8 public constant FLAG_SOURCE_ONLY = 8;
    uint64 public constant DOWNGRADE_DELAY = 24 hours;

    struct Pending {
        Rating rating;
        uint64 effectiveAt;
    }

    mapping(address => bool) public isScanner;
    mapping(bytes32 codehash => Rating) internal _ratings;
    mapping(bytes32 codehash => Pending) internal _pending;
    uint256 public ratedCount;

    event ScannerSet(address indexed scanner, bool ok);
    event Rated(bytes32 indexed codehash, address indexed target, uint8 severity, uint8 flags, bytes32 reportHash, address scanner);
    event DowngradeProposed(bytes32 indexed codehash, uint8 severity, uint8 flags, bytes32 reportHash, uint64 effectiveAt);
    event DowngradeVetoed(bytes32 indexed codehash);

    error NotScanner();
    error BadSeverity();
    error NoPending();
    error TooEarly();
    error NoCode();

    constructor(address admin) Ownable(admin) {}

    modifier onlyScanner() {
        if (!isScanner[msg.sender]) revert NotScanner();
        _;
    }

    function setScanner(address scanner, bool ok) external onlyOwner {
        isScanner[scanner] = ok;
        emit ScannerSet(scanner, ok);
    }

    /// @notice Rate a deployed contract; the code hash is read on-chain so it can't be mislabeled.
    function recordAddress(address target, uint8 severity, uint8 flags, bytes32 reportHash) external onlyScanner {
        if (target.code.length == 0) revert NoCode();
        _record(target.codehash, target, severity, flags, reportHash);
    }

    /// @notice Rate by code hash (pasted source uses keccak256 of the normalized source plus FLAG_SOURCE_ONLY).
    function record(bytes32 codehash, uint8 severity, uint8 flags, bytes32 reportHash) external onlyScanner {
        _record(codehash, address(0), severity, flags, reportHash);
    }

    function _record(bytes32 codehash, address target, uint8 severity, uint8 flags, bytes32 reportHash) internal {
        if (severity < LOW || severity > CRITICAL) revert BadSeverity();
        Rating memory next = Rating(severity, flags, uint64(block.timestamp), reportHash, msg.sender);
        Rating storage cur = _ratings[codehash];
        if (cur.severity != 0 && _looser(cur, next)) {
            uint64 at = uint64(block.timestamp) + DOWNGRADE_DELAY;
            _pending[codehash] = Pending(next, at);
            emit DowngradeProposed(codehash, severity, flags, reportHash, at);
            return;
        }
        if (cur.severity == 0) ratedCount += 1;
        _ratings[codehash] = next;
        delete _pending[codehash];
        emit Rated(codehash, target, severity, flags, reportHash, msg.sender);
    }

    /// @notice Looser = lower severity, or dropping the proxy or injection flag.
    function _looser(Rating storage cur, Rating memory next) internal view returns (bool) {
        if (next.severity < cur.severity) return true;
        uint8 safetyFlags = FLAG_PROXY | FLAG_INJECTION;
        return (cur.flags & safetyFlags & ~next.flags) != 0;
    }

    function finalizeDowngrade(bytes32 codehash) external {
        Pending storage p = _pending[codehash];
        if (p.effectiveAt == 0) revert NoPending();
        if (block.timestamp < p.effectiveAt) revert TooEarly();
        Rating memory r = p.rating;
        _ratings[codehash] = r;
        delete _pending[codehash];
        emit Rated(codehash, address(0), r.severity, r.flags, r.reportHash, r.scanner);
    }

    function vetoDowngrade(bytes32 codehash) external onlyOwner {
        if (_pending[codehash].effectiveAt == 0) revert NoPending();
        delete _pending[codehash];
        emit DowngradeVetoed(codehash);
    }

    function ratingOf(bytes32 codehash) external view returns (Rating memory) {
        return _ratings[codehash];
    }

    function ratingOfAddress(address target) external view returns (Rating memory) {
        if (target.code.length == 0) return Rating(0, 0, 0, bytes32(0), address(0));
        return _ratings[target.codehash];
    }

    function pendingOf(bytes32 codehash) external view returns (Pending memory) {
        return _pending[codehash];
    }
}
