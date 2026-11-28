// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import {Test} from "forge-std/Test.sol";
import {QuaestorVault} from "../src/QuaestorVault.sol";
import {VigilRegistry} from "../src/VigilRegistry.sol";
import {VigilCheckout} from "../src/VigilCheckout.sol";
import {QuaestorLens, IQuaestorVaultView} from "../src/QuaestorLens.sol";
import {MockTUSD8} from "../src/mocks/MockTUSD8.sol";
import {IVigilRegistry} from "../src/interfaces/IVigilRegistry.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import "../src/QuaestorTypes.sol";

/// @notice A contract payee used to exercise the Vigil gate.
contract Shop {
    uint256 public x;

    function poke() external {
        x += 1;
    }
}

contract OtherShop {
    uint256 public y;
}

abstract contract Base is Test {
    MockTUSD8 internal token;
    VigilRegistry internal registry;
    VigilCheckout internal checkout;
    QuaestorVault internal vault;
    QuaestorLens internal lens;

    address internal admin = makeAddr("admin");
    address internal treasury = makeAddr("treasury");
    address internal scanner;
    uint256 internal scannerKey;

    address internal owner;
    uint256 internal ownerKey;
    address internal agent;
    uint256 internal agentKey;
    address internal guardian = makeAddr("guardian");
    address internal relayer = makeAddr("relayer");

    address internal shopA = makeAddr("shopA");
    address internal shopB = makeAddr("shopB");
    address internal shopC = makeAddr("shopC");
    address internal attacker = makeAddr("attacker");

    uint256 internal constant ONE = 1_000_000; // 1 tUSD8
    uint256 internal constant SCAN_PRICE = 50_000;

    function setUp() public virtual {
        vm.warp(1_700_000_000);
        (owner, ownerKey) = makeAddrAndKey("owner");
        (agent, agentKey) = makeAddrAndKey("agent");
        (scanner, scannerKey) = makeAddrAndKey("scanner");

        token = new MockTUSD8();
        registry = new VigilRegistry(admin);
        checkout = new VigilCheckout(IERC20(address(token)), IVigilRegistry(address(registry)), admin, treasury, SCAN_PRICE);
        vault = new QuaestorVault(IERC20(address(token)), IVigilRegistry(address(registry)), address(checkout));
        lens = new QuaestorLens(IQuaestorVaultView(address(vault)));
        vm.startPrank(admin);
        checkout.setVault(address(vault));
        registry.setScanner(scanner, true);
        registry.setScanner(address(checkout), false);
        vm.stopPrank();

        token.mint(owner, 100 * ONE);
        vm.startPrank(owner);
        token.approve(address(vault), type(uint256).max);
        vault.deposit(20 * ONE);
        vm.stopPrank();
    }

    // ---------------------------------------------------------------------------------------------
    // Session helpers
    // ---------------------------------------------------------------------------------------------

    function _earnedParams() internal pure returns (SessionParams memory p) {
        p.mode = Mode.Earned;
        p.payeeMode = PayeeMode.Allowlist;
        p.speed = Speed.Standard;
        p.startTier = 0;
        p.ceilingTier = 4;
    }

    function _shops() internal view returns (address[] memory a) {
        a = new address[](3);
        a[0] = shopA;
        a[1] = shopB;
        a[2] = shopC;
    }

    function _one(address x) internal pure returns (address[] memory a) {
        a = new address[](1);
        a[0] = x;
    }

    function _newSession(SessionParams memory p, address[] memory payees) internal returns (uint256 id) {
        vm.prank(owner);
        id = vault.createSession(agent, p, payees);
    }

    function _defaultSession() internal returns (uint256) {
        return _newSession(_earnedParams(), _shops());
    }

    function _demoSession() internal returns (uint256) {
        SessionParams memory p = _earnedParams();
        p.speed = Speed.Demo;
        return _newSession(p, _shops());
    }

    function _pay(uint256 id, address to, uint256 amount) internal returns (Decision d, Reason r, uint256 reqId) {
        vm.prank(agent);
        return vault.pay(id, to, amount, bytes32("ref"));
    }

    function _status(uint256 id) internal view returns (SessionStatus memory) {
        return lens.statusOf(id);
    }

    function _session(uint256 id) internal view returns (Session memory) {
        return vault.getSession(id);
    }

    // ---------------------------------------------------------------------------------------------
    // Signing helpers
    // ---------------------------------------------------------------------------------------------

    function _vaultDomain() internal view returns (bytes32) {
        return keccak256(
            abi.encode(
                keccak256("EIP712Domain(string name,string version,uint256 chainId,address verifyingContract)"),
                keccak256("Quaestor"),
                keccak256("1"),
                block.chainid,
                address(vault)
            )
        );
    }

    function _signPayment(uint256 key, uint256 id, address to, uint256 amount, bytes32 ref, bytes32 nonce, uint256 deadline)
        internal
        view
        returns (bytes memory)
    {
        bytes32 structHash =
            keccak256(abi.encode(vault.PAYMENT_INTENT_TYPEHASH(), id, to, amount, ref, nonce, deadline));
        bytes32 digest = keccak256(abi.encodePacked("\x19\x01", _vaultDomain(), structHash));
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(key, digest);
        return abi.encodePacked(r, s, v);
    }

    function _signHold(
        uint256 key,
        uint256 id,
        address merchant,
        uint256 amount,
        bytes32 ref,
        uint64 ttl,
        bytes32 nonce,
        uint256 deadline
    ) internal view returns (bytes memory) {
        bytes32 structHash = keccak256(
            abi.encode(vault.HOLD_INTENT_TYPEHASH(), id, merchant, amount, ref, uint256(ttl), nonce, deadline)
        );
        bytes32 digest = keccak256(abi.encodePacked("\x19\x01", _vaultDomain(), structHash));
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(key, digest);
        return abi.encodePacked(r, s, v);
    }

    function _sign3009(
        uint256 key,
        bytes32 typehash,
        address from,
        address to,
        uint256 value,
        uint256 validAfter,
        uint256 validBefore,
        bytes32 nonce
    ) internal view returns (uint8 v, bytes32 r, bytes32 s) {
        bytes32 structHash = keccak256(abi.encode(typehash, from, to, value, validAfter, validBefore, nonce));
        bytes32 digest = keccak256(abi.encodePacked("\x19\x01", token.DOMAIN_SEPARATOR(), structHash));
        return vm.sign(key, digest);
    }

    function _rate(address target, uint8 severity, uint8 flags) internal {
        vm.prank(scanner);
        registry.recordAddress(target, severity, flags, keccak256("report"));
    }
}
