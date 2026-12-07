// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Script, console} from "forge-std/Script.sol";

import {FuseboxRelay} from "../src/FuseboxRelay.sol";

/// @notice Deploys the gasless relay on X Layer mainnet (one relay serves every Fusebox wallet).
///         forge script script/DeployRelay.s.sol --rpc-url https://rpc.xlayer.tech --broadcast
contract DeployRelay is Script {
    function run() external returns (FuseboxRelay relay) {
        vm.startBroadcast(vm.envUint("DEPLOYER_PRIVATE_KEY"));
        relay = new FuseboxRelay();
        vm.stopBroadcast();
        console.log("FuseboxRelay", address(relay));
    }
}
