// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test, Vm} from "forge-std/Test.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";

import {FuseRegistry} from "../../src/FuseRegistry.sol";
import {FuseboxWallet} from "../../src/FuseboxWallet.sol";
import {FuseboxRelay} from "../../src/FuseboxRelay.sol";

/// @notice The gasless relay against live Fusebox wallets on an X Layer fork: Atlas (v1) and the Grant desk (v2),
///         with TapeOut's real processor judging every relayed payment. A relayed payment must get exactly the
///         verdict the wallet's own free check() predicts.
///         forge test --fork-url https://rpc.xlayer.tech --match-path test/fork/RelayFork.t.sol
contract RelayForkTest is Test {
    address constant USDT0 = 0x779Ded0c9e1022225f8E0630b35a9b54bE713736;
    address constant SUPPLIER = 0x69dB89385E8a69278a49335C432d0c70ec86A6C4; // Kano Cotton, a saved payee
    FuseboxWallet constant ATLAS = FuseboxWallet(payable(0x0Db0457715a6445D8a65F820d717a6B39Be66800));
    FuseboxWallet constant GRANTS = FuseboxWallet(payable(0x2867BB719dF17bE84AAb9DdFb4dc334dc570b5f8));

    FuseboxRelay relay;
    Vm.Wallet key;
    address relayer = makeAddr("fork relayer");

    function setUp() public {
        if (block.chainid != 196) {
            vm.skip(true);
            return;
        }
        relay = new FuseboxRelay();
        key = vm.createWallet("fork gasless agent");
    }

    function _enable(FuseboxWallet w) internal {
        address o = w.owner();
        vm.startPrank(o);
        w.setAgent(key.addr, true);
        w.setAgent(address(relay), true);
        vm.stopPrank();
        // enough prepaid fees that only the fuses decide (both wallets hold a float of their own). The funder gets its
        // USD₮0 from deal(), so the test never depends on what a live team wallet happens to hold.
        FuseRegistry r = w.registry();
        address funder = makeAddr("fork funder");
        deal(USDT0, funder, 10_000);
        vm.startPrank(funder);
        IERC20(USDT0).approve(address(r), 10_000);
        r.deposit(address(w), 10_000);
        vm.stopPrank();
    }

    function _relayAndCompare(FuseboxWallet w, address to, uint256 amount, string memory memo) internal returns (bool allowed) {
        (bool predicted, uint8[] memory expect,,) = w.check(USDT0, to, amount);
        uint256 nonce = relay.nonces(key.addr);
        uint256 deadline = block.timestamp + 600;
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(key, relay.payDigest(address(w), USDT0, to, amount, memo, nonce, deadline));
        uint256 before = IERC20(USDT0).balanceOf(to);
        vm.recordLogs();
        vm.prank(relayer);
        (allowed,) = relay.pay(address(w), USDT0, to, amount, memo, key.addr, deadline, abi.encodePacked(r, s, v));
        assertEq(allowed, predicted, "relayed verdict == check()");
        Vm.Log[] memory logs = vm.getRecordedLogs();
        uint8[] memory status;
        for (uint256 i = logs.length; i > 0; --i) {
            if (logs[i - 1].emitter == address(w) && logs[i - 1].topics[0] == FuseboxWallet.Decision.selector) {
                (,,,, status,,,,,) = abi.decode(
                    logs[i - 1].data, (address, uint256, bool, uint256[], uint8[], bytes[], bytes[], uint256, bytes32, string)
                );
                assertEq(address(uint160(uint256(logs[i - 1].topics[2]))), address(relay), "the relay is the recorded caller");
                break;
            }
        }
        assertEq(status.length, expect.length);
        for (uint256 i; i < status.length; ++i) {
            assertEq(status[i], expect[i], "each fuse, same answer");
            assertLt(status[i], 2, "the real processor ran every fuse (pass or blew, never failed or untrusted)");
        }
        assertEq(IERC20(USDT0).balanceOf(to) - before, allowed ? amount : 0);
    }

    function test_atlas_v1_pays_its_supplier_gaslessly_and_stops_a_stranger() public {
        _enable(ATLAS);
        _relayAndCompare(ATLAS, SUPPLIER, 1_000, "gasless: Kano Cotton invoice");
        assertFalse(_relayAndCompare(ATLAS, makeAddr("fork stranger"), 1_000, "gasless: priority fee"), "a stranger is never paid");
    }

    function test_grants_v2_lead_approver_judges_a_relayed_tranche() public {
        _enable(GRANTS);
        _relayAndCompare(GRANTS, SUPPLIER, 1_000, "gasless: small grant");
        // above the 0.010 lead-approver line: stopped unless seat 1 and another seat signed this exact payment
        _relayAndCompare(GRANTS, SUPPLIER, 11_000, "gasless: tranche above the line");
    }

    function test_the_agent_freezes_atlas_without_gas() public {
        _enable(ATLAS);
        uint256 deadline = block.timestamp + 600;
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(key, relay.freezeDigest(address(ATLAS), relay.nonces(key.addr), deadline));
        vm.prank(relayer);
        relay.freeze(address(ATLAS), key.addr, deadline, abi.encodePacked(r, s, v));
        (bool allowed,,,) = ATLAS.check(USDT0, SUPPLIER, 1_000);
        assertFalse(allowed, "frozen: even the saved supplier is stopped");
    }
}
