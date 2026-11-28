// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {Ownable, Ownable2Step} from "@openzeppelin/contracts/access/Ownable2Step.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";

import {IERC3009} from "./interfaces/IERC3009.sol";
import {IVigilRegistry} from "./interfaces/IVigilRegistry.sol";
import {Hold, HoldStatus} from "./QuaestorTypes.sol";

interface IScannerRole {
    function isScanner(address) external view returns (bool);
}

interface IQuaestorHolds {
    function getHold(uint256 holdId) external view returns (Hold memory);
    function captureHold(uint256 holdId, uint256 amount) external;
    function voidHold(uint256 holdId) external;
}

/// @title VigilCheckout
/// @notice Collects Vigil scan fees with authorize-then-capture. A person signs an EIP-3009
/// ReceiveWithAuthorization to this contract; an agent opens a Quaestor hold with this contract as merchant.
/// The scanner captures only after the rating is on-chain. A failed scan never captures: the person's
/// signature expires unused and the agent's hold is voided.
contract VigilCheckout is Ownable2Step, ReentrancyGuard {
    using SafeERC20 for IERC20;

    IERC20 public immutable token;
    IVigilRegistry public immutable registry;
    address public vault; // set once, after the vault is deployed

    uint256 public price; // tUSD8 units (6 decimals); default 0.05 = 50_000
    address public treasury;
    mapping(bytes32 scanId => bool) public scanPaid;
    uint256 public scansPaid;

    event ScanPaid(bytes32 indexed scanId, address indexed payer, uint256 amount, bytes32 indexed codehash, uint256 holdId);
    event AgentScanVoided(uint256 indexed holdId);
    event PriceSet(uint256 price);
    event TreasurySet(address treasury);
    event VaultSet(address vault);

    error NotScanner();
    error AlreadyPaid();
    error Underpaid();
    error NotRated();
    error BadHold();
    error VaultAlreadySet();

    constructor(IERC20 token_, IVigilRegistry registry_, address admin, address treasury_, uint256 price_)
        Ownable(admin)
    {
        token = token_;
        registry = registry_;
        treasury = treasury_;
        price = price_;
    }

    modifier onlyScanner() {
        if (!IScannerRole(address(registry)).isScanner(msg.sender)) revert NotScanner();
        _;
    }

    function setVault(address vault_) external onlyOwner {
        if (vault != address(0)) revert VaultAlreadySet();
        vault = vault_;
        emit VaultSet(vault_);
    }

    function setPrice(uint256 price_) external onlyOwner {
        price = price_;
        emit PriceSet(price_);
    }

    function setTreasury(address treasury_) external onlyOwner {
        treasury = treasury_;
        emit TreasurySet(treasury_);
    }

    /// @notice The EIP-3009 nonce a payer must sign for a given scan. Binds one signature to one scan.
    function nonceFor(bytes32 scanId) public pure returns (bytes32) {
        return keccak256(abi.encodePacked(scanId));
    }

    /// @notice Capture a person's scan fee after the rating is on-chain. Only this contract can pull with a
    /// ReceiveWithAuthorization (to == msg.sender), so nobody can front-run the fee.
    function captureScan(
        bytes32 scanId,
        bytes32 codehash,
        address from,
        uint256 value,
        uint256 validAfter,
        uint256 validBefore,
        uint8 v,
        bytes32 r,
        bytes32 s
    ) external onlyScanner nonReentrant {
        if (scanPaid[scanId]) revert AlreadyPaid();
        if (value < price) revert Underpaid();
        if (registry.ratingOf(codehash).ratedAt == 0) revert NotRated();
        scanPaid[scanId] = true;
        scansPaid += 1;
        IERC3009(address(token)).receiveWithAuthorization(
            from, address(this), value, validAfter, validBefore, nonceFor(scanId), v, r, s
        );
        token.safeTransfer(treasury, value);
        emit ScanPaid(scanId, from, value, codehash, 0);
    }

    /// @notice Capture an agent's scan hold (merchant = this contract, ref = scanId) after the rating posts.
    function captureAgentScan(uint256 holdId, bytes32 scanId, bytes32 codehash) external onlyScanner nonReentrant {
        if (scanPaid[scanId]) revert AlreadyPaid();
        Hold memory h = IQuaestorHolds(vault).getHold(holdId);
        if (h.merchant != address(this) || h.ref != scanId || h.status != HoldStatus.Open) revert BadHold();
        if (h.amount < price) revert Underpaid();
        if (registry.ratingOf(codehash).ratedAt == 0) revert NotRated();
        scanPaid[scanId] = true;
        scansPaid += 1;
        uint256 amount = price;
        IQuaestorHolds(vault).captureHold(holdId, amount);
        token.safeTransfer(treasury, amount);
        emit ScanPaid(scanId, address(0), amount, codehash, holdId);
    }

    /// @notice A failed agent scan: release the hold, nothing is charged.
    function voidAgentScan(uint256 holdId) external onlyScanner {
        IQuaestorHolds(vault).voidHold(holdId);
        emit AgentScanVoided(holdId);
    }
}
