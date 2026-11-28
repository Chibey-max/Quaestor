// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import {Script, console2} from "forge-std/Script.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {QuaestorVault} from "../src/QuaestorVault.sol";
import {QuaestorLens, IQuaestorVaultView} from "../src/QuaestorLens.sol";
import {QuaestorTrees, IQuaestorVaultForTrees} from "../src/QuaestorTrees.sol";
import {VigilRegistry} from "../src/VigilRegistry.sol";
import {VigilCheckout} from "../src/VigilCheckout.sol";
import {ReportVault} from "../src/demo/ReportVault.sol";
import {MockTUSD8} from "../src/mocks/MockTUSD8.sol";
import {IVigilRegistry} from "../src/interfaces/IVigilRegistry.sol";

/// @notice Deploys the whole Quaestor stack.
///
/// Aevum (always legacy txs):
///   forge script script/Deploy.s.sol --rpc-url aevum --broadcast --legacy --private-key $DEPLOYER_PRIVATE_KEY
/// Local anvil (deploys a mock tUSD8):
///   LOCAL=1 forge script script/Deploy.s.sol --rpc-url http://127.0.0.1:8545 --broadcast --legacy --private-key <anvil key>
///
/// Env: TUSD8_ADDRESS, SCANNER_ADDRESS, TREASURY_ADDRESS (default deployer), SCAN_PRICE_UNITS (default 50000).
/// Writes deployments/<chainId>.json.
contract Deploy is Script {
    function run() external {
        bool local = vm.envOr("LOCAL", false);
        address deployer = msg.sender;
        address scanner = vm.envOr("SCANNER_ADDRESS", deployer);
        address treasury = vm.envOr("TREASURY_ADDRESS", deployer);
        uint256 price = vm.envOr("SCAN_PRICE_UNITS", uint256(50_000));

        vm.startBroadcast();
        address tokenAddr;
        if (local) {
            MockTUSD8 mock = new MockTUSD8();
            mock.mint(deployer, 1_000_000_000);
            tokenAddr = address(mock);
        } else {
            tokenAddr = vm.envAddress("TUSD8_ADDRESS");
        }
        uint256 deployBlock = block.number;

        VigilRegistry registry = new VigilRegistry(deployer);
        VigilCheckout checkout =
            new VigilCheckout(IERC20(tokenAddr), IVigilRegistry(address(registry)), deployer, treasury, price);
        QuaestorVault vault = new QuaestorVault(IERC20(tokenAddr), IVigilRegistry(address(registry)), address(checkout));
        checkout.setVault(address(vault));
        registry.setScanner(scanner, true);
        QuaestorLens lens = new QuaestorLens(IQuaestorVaultView(address(vault)));
        QuaestorTrees trees = new QuaestorTrees(IQuaestorVaultForTrees(address(vault)));
        ReportVault trap = new ReportVault(tokenAddr, vm.envOr("TRAP_EDITION", uint256(1)));
        vm.stopBroadcast();

        string memory k = "deployment";
        vm.serializeUint(k, "chainId", block.chainid);
        vm.serializeUint(k, "deployBlock", deployBlock);
        vm.serializeAddress(k, "tusd8", tokenAddr);
        vm.serializeAddress(k, "vault", address(vault));
        vm.serializeAddress(k, "lens", address(lens));
        vm.serializeAddress(k, "trees", address(trees));
        vm.serializeAddress(k, "vigilRegistry", address(registry));
        vm.serializeAddress(k, "vigilCheckout", address(checkout));
        vm.serializeAddress(k, "reportVault", address(trap));
        vm.serializeAddress(k, "scanner", scanner);
        string memory json = vm.serializeAddress(k, "treasury", treasury);
        string memory path = string.concat("deployments/", vm.toString(block.chainid), ".json");
        vm.writeJson(json, path);

        console2.log("tUSD8         ", tokenAddr);
        console2.log("QuaestorVault ", address(vault));
        console2.log("QuaestorLens  ", address(lens));
        console2.log("QuaestorTrees ", address(trees));
        console2.log("VigilRegistry ", address(registry));
        console2.log("VigilCheckout ", address(checkout));
        console2.log("ReportVault   ", address(trap));
        console2.log("deploy block  ", deployBlock);
    }
}
