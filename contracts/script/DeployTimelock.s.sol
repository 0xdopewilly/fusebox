// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Script, console} from "forge-std/Script.sol";

import {FuseboxTimelockFactory} from "../src/FuseboxTimelock.sol";

/// @notice Deploys the owner-timelock factory on X Layer mainnet.
///         forge script script/DeployTimelock.s.sol --rpc-url https://rpc.xlayer.tech --broadcast
contract DeployTimelock is Script {
    function run() external returns (FuseboxTimelockFactory factory) {
        vm.startBroadcast(vm.envUint("DEPLOYER_PRIVATE_KEY"));
        factory = new FuseboxTimelockFactory();
        vm.stopBroadcast();
        console.log("FuseboxTimelockFactory", address(factory));
    }
}
