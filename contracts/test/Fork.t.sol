// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import {Test} from "forge-std/Test.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {QuaestorVault} from "../src/QuaestorVault.sol";
import {VigilRegistry} from "../src/VigilRegistry.sol";
import {VigilCheckout} from "../src/VigilCheckout.sol";
import {IVigilRegistry} from "../src/interfaces/IVigilRegistry.sol";
import "../src/QuaestorTypes.sol";

interface ITUSD8 {
    function name() external view returns (string memory);
    function decimals() external view returns (uint8);
    function DOMAIN_SEPARATOR() external view returns (bytes32);
    function balanceOf(address) external view returns (uint256);
}

/// @notice Fork tests against real tUSD8 on Aevum. Skipped unless AEVUM_RPC_URL is set:
///   AEVUM_RPC_URL=https://rpc-test.qday.info forge test --match-contract Fork
/// Run on your machine (the sandbox cannot reach the Aevum RPC). Use `make fork` for an anvil fork with
/// --hardfork shanghai.
contract ForkTest is Test {
    address internal constant TUSD8 = 0x456569838f1d43009A91ebA4263147Afd7233483;
    bytes32 internal constant RECEIVE_TYPEHASH = keccak256(
        "ReceiveWithAuthorization(address from,address to,uint256 value,uint256 validAfter,uint256 validBefore,bytes32 nonce)"
    );

    bool internal enabled;
    QuaestorVault internal vault;
    VigilRegistry internal registry;
    VigilCheckout internal checkout;
    address internal owner;
    uint256 internal ownerKey;

    function setUp() public {
        string memory rpc = vm.envOr("AEVUM_RPC_URL", string(""));
        if (bytes(rpc).length == 0) return;
        vm.createSelectFork(rpc);
        enabled = true;
        (owner, ownerKey) = makeAddrAndKey("fork-owner");
        registry = new VigilRegistry(address(this));
        checkout = new VigilCheckout(IERC20(TUSD8), IVigilRegistry(address(registry)), address(this), address(this), 50_000);
        vault = new QuaestorVault(IERC20(TUSD8), IVigilRegistry(address(registry)), address(checkout));
        checkout.setVault(address(vault));
        deal(TUSD8, owner, 5_000_000);
    }

    function test_fork_tusd8_matches_expectations() public view {
        if (!enabled) return;
        assertEq(block.chainid, 44005);
        assertEq(ITUSD8(TUSD8).decimals(), 6);
        bytes32 expected = keccak256(
            abi.encode(
                keccak256("EIP712Domain(string name,string version,uint256 chainId,address verifyingContract)"),
                keccak256("tUSD8"),
                keccak256("2"),
                block.chainid,
                TUSD8
            )
        );
        assertEq(ITUSD8(TUSD8).DOMAIN_SEPARATOR(), expected);
    }

    function test_fork_gasless_deposit_and_pay() public {
        if (!enabled) return;
        bytes32 nonce = keccak256("fork-dep");
        uint256 vb = block.timestamp + 1 hours;
        bytes32 digest = keccak256(
            abi.encodePacked(
                "\x19\x01",
                ITUSD8(TUSD8).DOMAIN_SEPARATOR(),
                keccak256(abi.encode(RECEIVE_TYPEHASH, owner, address(vault), 1_000_000, 0, vb, nonce))
            )
        );
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(ownerKey, digest);
        vault.depositWithAuthorization(owner, 1_000_000, 0, vb, nonce, v, r, s);
        assertEq(vault.balanceOf(owner), 1_000_000);

        address agent = makeAddr("fork-agent");
        address shop = makeAddr("fork-shop");
        SessionParams memory p;
        p.ceilingTier = 4;
        address[] memory payees = new address[](1);
        payees[0] = shop;
        vm.prank(owner);
        uint256 id = vault.createSession(agent, p, payees);
        vm.prank(agent);
        (Decision d,,) = vault.pay(id, shop, 50_000, bytes32(0));
        assertEq(uint8(d), uint8(Decision.Paid));
        assertEq(ITUSD8(TUSD8).balanceOf(shop), 50_000);
        assertEq(IERC20(TUSD8).balanceOf(address(vault)), vault.totalBalances() + vault.totalHeld());
    }
}
