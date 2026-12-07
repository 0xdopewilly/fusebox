// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Vm} from "forge-std/Test.sol";
import {Base} from "./Base.t.sol";
import {FuseboxWallet} from "../src/FuseboxWallet.sol";
import {FuseboxTimelock, FuseboxTimelockFactory} from "../src/FuseboxTimelock.sol";
import {Sockets} from "../src/libraries/Sockets.sol";

/// @notice The owner timelock: tightening is instant, everything else waits in public and can be cancelled.
contract FuseboxTimelockTest is Base {
    FuseboxTimelockFactory internal tlFactory;
    FuseboxTimelock internal tl;
    address internal guardian = makeAddr("guardian");
    address internal thief = makeAddr("thief");
    uint32 internal constant DAY = 1 days;

    function setUp() public override {
        super.setUp();
        tlFactory = new FuseboxTimelockFactory();
        vm.prank(owner);
        tl = tlFactory.create(guardian, DAY);
        // the wallet's two-step handover: the owner names the timelock, the timelock accepts
        vm.prank(owner);
        wallet.transferOwnership(address(tl));
        vm.prank(owner);
        tl.acceptOwnership(address(wallet));
    }

    function _queue(bytes memory data) internal returns (uint256 id) {
        vm.prank(owner);
        id = tl.queue(address(wallet), 0, data);
    }

    function _drainCall() internal view returns (bytes memory) {
        uint256 all = usdt.balanceOf(address(wallet));
        return abi.encodeCall(FuseboxWallet.execute, (address(usdt), 0, abi.encodeCall(usdt.transfer, (thief, all))));
    }

    function test_factory_makes_a_timelock_owned_by_the_caller() public {
        vm.recordLogs();
        vm.prank(supplier);
        FuseboxTimelock t = tlFactory.create(address(0), 2 hours);
        assertEq(t.owner(), supplier);
        assertEq(t.guardian(), address(0));
        assertEq(t.delay(), 2 hours);
        assertTrue(tlFactory.isTimelock(address(t)));
        assertFalse(tlFactory.isTimelock(address(wallet)));
        Vm.Log[] memory logs = vm.getRecordedLogs();
        assertEq(logs[logs.length - 1].topics[1], bytes32(uint256(uint160(address(t)))));
    }

    function test_handover_makes_the_timelock_the_owner() public {
        assertEq(wallet.owner(), address(tl));
        // the old owner key can no longer touch the wallet directly
        vm.prank(owner);
        vm.expectRevert(FuseboxWallet.NotOwner.selector);
        wallet.unfreeze();
        vm.prank(owner);
        vm.expectRevert(FuseboxWallet.NotOwner.selector);
        wallet.execute(address(usdt), 0, abi.encodeCall(usdt.transfer, (thief, 1)));
    }

    function test_guardian_freezes_at_once_and_unfreezing_waits() public {
        vm.prank(guardian);
        assertGt(tl.freeze(address(wallet)), 0);
        assertFalse(pay(supplier, 1 * USDT), "a frozen wallet pays nobody");

        uint256 id = _queue(abi.encodeCall(FuseboxWallet.unfreeze, ()));
        vm.prank(owner);
        vm.expectRevert(abi.encodeWithSelector(FuseboxTimelock.TooEarly.selector, id, uint64(block.timestamp + DAY)));
        tl.execute(id);

        vm.warp(block.timestamp + DAY);
        vm.prank(owner);
        tl.execute(id);
        assertTrue(pay(supplier, 1 * USDT), "unfrozen after the delay");
    }

    function test_a_stolen_owner_key_cannot_drain_before_the_guardian_cancels() public {
        uint256 before = usdt.balanceOf(address(wallet));
        // the thief holds the owner key and queues a drain; it is public at once
        vm.expectEmit(true, true, false, false, address(tl));
        emit FuseboxTimelock.Queued(0, address(wallet), 0, "", 0);
        uint256 id = _queue(_drainCall());
        vm.prank(owner);
        vm.expectRevert();
        tl.execute(id); // too early

        // the guardian sees it, freezes the wallet and cancels the drain
        vm.startPrank(guardian);
        tl.freeze(address(wallet));
        tl.cancel(id);
        vm.stopPrank();

        vm.warp(block.timestamp + DAY);
        vm.prank(owner);
        vm.expectRevert(abi.encodeWithSelector(FuseboxTimelock.NotQueued.selector, id));
        tl.execute(id);
        assertEq(usdt.balanceOf(address(wallet)), before, "nothing left the wallet");
        assertEq(usdt.balanceOf(thief), 0);
    }

    function test_raising_a_cap_waits_and_then_applies() public {
        uint256 id = _queue(abi.encodeCall(FuseboxWallet.setFuseParams, (0, capParams(200))));
        // today the old cap of 50 still holds: 19 + 19 pass, the next 15 would make 53
        assertTrue(pay(supplier, 19 * USDT));
        assertTrue(pay(supplier, 19 * USDT));
        assertFalse(pay(supplier, 15 * USDT), "still capped at 50 while the raise waits");

        vm.warp(block.timestamp + DAY);
        vm.prank(owner);
        tl.execute(id);
        assertTrue(pay(supplier, 19 * USDT));
        assertTrue(pay(supplier, 19 * USDT));
        assertTrue(pay(supplier, 15 * USDT), "53 in a day passes once the raise has run");
    }

    function test_owner_tightens_at_once() public {
        vm.prank(owner);
        tl.removeAgent(address(wallet), agent);
        vm.prank(agent);
        vm.expectRevert(FuseboxWallet.NotAgent.selector);
        wallet.pay(address(usdt), supplier, 1 * USDT, "after removal");

        vm.prank(owner);
        tl.removePayee(address(wallet), supplier);
        assertEq(wallet.payeeAddedAt(supplier), 0);

        vm.prank(guardian);
        tl.pause(address(wallet));
        assertTrue(wallet.paused());
    }

    function test_roles() public {
        vm.prank(guardian);
        vm.expectRevert(FuseboxTimelock.NotOwner.selector);
        tl.queue(address(wallet), 0, abi.encodeCall(FuseboxWallet.unfreeze, ()));

        uint256 id = _queue(abi.encodeCall(FuseboxWallet.unfreeze, ()));
        vm.warp(block.timestamp + DAY);
        vm.prank(guardian);
        vm.expectRevert(FuseboxTimelock.NotOwner.selector);
        tl.execute(id);

        vm.prank(thief);
        vm.expectRevert(FuseboxTimelock.NotOwnerOrGuardian.selector);
        tl.cancel(id);
        vm.prank(thief);
        vm.expectRevert(FuseboxTimelock.NotOwnerOrGuardian.selector);
        tl.freeze(address(wallet));
        vm.prank(guardian);
        vm.expectRevert(FuseboxTimelock.NotOwner.selector);
        tl.removeAgent(address(wallet), agent);

        // the owner can cancel too
        vm.prank(owner);
        tl.cancel(id);
        assertEq(uint8(tl.op(id).state), uint8(FuseboxTimelock.State.Cancelled));
    }

    function test_no_guardian_means_only_the_owner_acts() public {
        vm.prank(owner);
        FuseboxTimelock solo = tlFactory.create(address(0), DAY);
        vm.prank(address(0));
        vm.expectRevert(FuseboxTimelock.NotOwnerOrGuardian.selector);
        solo.freeze(address(wallet));
    }

    function test_settings_change_only_through_the_queue() public {
        vm.prank(owner);
        vm.expectRevert(FuseboxTimelock.NotSelf.selector);
        tl.setDelay(5 minutes);
        vm.prank(owner);
        vm.expectRevert(FuseboxTimelock.NotSelf.selector);
        tl.setOwner(thief);

        vm.startPrank(owner);
        uint256 a = tl.queue(address(tl), 0, abi.encodeCall(FuseboxTimelock.setDelay, (2 days)));
        uint256 b = tl.queue(address(tl), 0, abi.encodeCall(FuseboxTimelock.setGuardian, (address(0))));
        uint256 c = tl.queue(address(tl), 0, abi.encodeCall(FuseboxTimelock.setDelay, (1 minutes)));
        vm.warp(block.timestamp + DAY);
        tl.execute(a);
        tl.execute(b);
        vm.expectRevert(
            abi.encodeWithSelector(
                FuseboxTimelock.CallFailed.selector,
                abi.encodeWithSelector(FuseboxTimelock.BadDelay.selector, uint32(1 minutes))
            )
        );
        tl.execute(c);
        vm.stopPrank();
        assertEq(tl.delay(), 2 days);
        assertEq(tl.guardian(), address(0));
    }

    function test_constructor_bounds() public {
        vm.expectRevert(abi.encodeWithSelector(FuseboxTimelock.BadDelay.selector, uint32(1 minutes)));
        new FuseboxTimelock(owner, guardian, 1 minutes);
        vm.expectRevert(abi.encodeWithSelector(FuseboxTimelock.BadDelay.selector, uint32(31 days)));
        new FuseboxTimelock(owner, guardian, 31 days);
        vm.expectRevert(FuseboxTimelock.ZeroAddress.selector);
        new FuseboxTimelock(address(0), guardian, DAY);
    }

    function test_a_ready_change_expires_after_the_grace_period() public {
        uint256 id = _queue(abi.encodeCall(FuseboxWallet.unfreeze, ()));
        vm.warp(block.timestamp + DAY + tl.GRACE() + 1);
        vm.prank(owner);
        vm.expectRevert(abi.encodeWithSelector(FuseboxTimelock.Expired.selector, id));
        tl.execute(id);
    }

    function test_handing_the_wallet_back_also_waits() public {
        address next = makeAddr("next owner");
        uint256 id = _queue(abi.encodeCall(FuseboxWallet.transferOwnership, (next)));
        vm.warp(block.timestamp + DAY);
        vm.prank(owner);
        tl.execute(id);
        vm.prank(next);
        wallet.acceptOwnership();
        assertEq(wallet.owner(), next);
    }

    function test_a_failing_call_keeps_nothing_half_done() public {
        uint256 id = _queue(abi.encodeCall(FuseboxWallet.removeFuse, (99)));
        vm.warp(block.timestamp + DAY);
        vm.prank(owner);
        vm.expectRevert();
        tl.execute(id);
        assertEq(
            uint8(tl.op(id).state), uint8(FuseboxTimelock.State.Queued), "a reverted run can be retried or cancelled"
        );
        assertEq(tl.ops().length, 1);
    }
}
