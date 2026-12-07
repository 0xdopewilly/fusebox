// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Vm} from "forge-std/Test.sol";
import {Base} from "./Base.t.sol";
import {FuseboxWallet} from "../src/FuseboxWallet.sol";
import {FuseboxRelay} from "../src/FuseboxRelay.sol";
import {FuseboxTimelock, FuseboxTimelockFactory} from "../src/FuseboxTimelock.sol";
import {ECDSA} from "@openzeppelin/contracts/utils/cryptography/ECDSA.sol";

/// @dev A smart-account agent: valid signatures are its operator key's.
contract SmartAgent {
    address internal immutable operator;

    constructor(address operator_) {
        operator = operator_;
    }

    function isValidSignature(bytes32 hash, bytes calldata sig) external view returns (bytes4) {
        return ECDSA.recover(hash, sig) == operator ? bytes4(0x1626ba7e) : bytes4(0xffffffff);
    }
}

/// @notice Gasless agents: a signed payment, submitted by anyone, judged by every fuse like any other.
contract FuseboxRelayTest is Base {
    FuseboxRelay internal relay;
    Vm.Wallet internal key; // the gasless agent key: it never holds gas
    address internal relayer = makeAddr("anyone with gas");
    uint256 internal constant HOUR = 1 hours;

    function setUp() public override {
        super.setUp();
        relay = new FuseboxRelay();
        key = vm.createWallet("gasless agent");
        vm.startPrank(owner);
        wallet.setAgent(key.addr, true);
        wallet.setAgent(address(relay), true);
        vm.stopPrank();
    }

    function _sign(Vm.Wallet memory k, FuseboxWallet w, address to, uint256 amount, string memory memo, uint256 nonce, uint256 deadline)
        internal
        returns (bytes memory)
    {
        bytes32 d = relay.payDigest(address(w), address(usdt), to, amount, memo, nonce, deadline);
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(k, d);
        return abi.encodePacked(r, s, v);
    }

    function _relay(FuseboxWallet w, address to, uint256 amount, string memory memo, address signer, uint256 deadline, bytes memory sig)
        internal
        returns (bool allowed, uint256 id)
    {
        vm.prank(relayer);
        return relay.pay(address(w), address(usdt), to, amount, memo, signer, deadline, sig);
    }

    function test_a_signed_payment_is_paid_and_the_signer_never_needs_gas() public {
        assertEq(key.addr.balance, 0);
        uint256 deadline = block.timestamp + HOUR;
        bytes memory sig = _sign(key, wallet, supplier, 7 * USDT, "invoice 118", 0, deadline);
        uint256 before = usdt.balanceOf(supplier);

        vm.expectEmit(true, true, true, true, address(relay));
        emit FuseboxRelay.Relayed(address(wallet), key.addr, relayer, 1, true, 0);
        (bool allowed, uint256 id) = _relay(wallet, supplier, 7 * USDT, "invoice 118", key.addr, deadline, sig);

        assertTrue(allowed);
        assertEq(id, 1);
        assertEq(usdt.balanceOf(supplier) - before, 7 * USDT);
        assertEq(relay.nonces(key.addr), 1);
        assertEq(wallet.decisionCount(), 1);
    }

    function test_every_fuse_still_judges_a_relayed_payment() public {
        uint256 deadline = block.timestamp + HOUR;
        uint256 before = usdt.balanceOf(address(wallet));
        // a prompt-injected payment to a stranger: Payee Guard and the Breaker say no, nothing moves
        bytes memory sig = _sign(key, wallet, scammer, 1 * USDT, "priority access fee", 0, deadline);
        vm.recordLogs();
        (bool allowed,) = _relay(wallet, scammer, 1 * USDT, "priority access fee", key.addr, deadline, sig);
        assertFalse(allowed);
        (,, uint8[] memory status,,,) = lastDecision(vm.getRecordedLogs());
        assertEq(status[1], 1, "Payee Guard blew");
        assertEq(status[2], 1, "Breaker blew");
        assertEq(usdt.balanceOf(scammer), 0);
        assertEq(usdt.balanceOf(address(wallet)), before);

        // and the Breaker's latch now stops the next relayed payment too, even to the saved supplier
        sig = _sign(key, wallet, supplier, 1 * USDT, "real invoice", 1, deadline);
        (allowed,) = _relay(wallet, supplier, 1 * USDT, "real invoice", key.addr, deadline, sig);
        assertFalse(allowed, "latched breaker");
    }

    function test_the_daily_cap_counts_relayed_and_direct_payments_together() public {
        uint256 deadline = block.timestamp + HOUR;
        assertTrue(pay(supplier, 19 * USDT)); // the agent pays directly
        bytes memory sig = _sign(key, wallet, supplier, 19 * USDT, "b", 0, deadline);
        (bool allowed,) = _relay(wallet, supplier, 19 * USDT, "b", key.addr, deadline, sig);
        assertTrue(allowed);
        sig = _sign(key, wallet, supplier, 15 * USDT, "c", 1, deadline);
        (allowed,) = _relay(wallet, supplier, 15 * USDT, "c", key.addr, deadline, sig);
        assertFalse(allowed, "53 > cap of 50");
    }

    function test_a_signature_works_once() public {
        uint256 deadline = block.timestamp + HOUR;
        bytes memory sig = _sign(key, wallet, supplier, 1 * USDT, "once", 0, deadline);
        _relay(wallet, supplier, 1 * USDT, "once", key.addr, deadline, sig);
        vm.prank(relayer);
        vm.expectRevert(FuseboxRelay.BadSignature.selector);
        relay.pay(address(wallet), address(usdt), supplier, 1 * USDT, "once", key.addr, deadline, sig);
        assertEq(wallet.decisionCount(), 1);
    }

    function test_any_change_to_what_was_signed_voids_it() public {
        uint256 deadline = block.timestamp + HOUR;
        bytes memory sig = _sign(key, wallet, supplier, 1 * USDT, "memo", 0, deadline);
        vm.startPrank(relayer);
        vm.expectRevert(FuseboxRelay.BadSignature.selector);
        relay.pay(address(wallet), address(usdt), scammer, 1 * USDT, "memo", key.addr, deadline, sig); // payee
        vm.expectRevert(FuseboxRelay.BadSignature.selector);
        relay.pay(address(wallet), address(usdt), supplier, 2 * USDT, "memo", key.addr, deadline, sig); // amount
        vm.expectRevert(FuseboxRelay.BadSignature.selector);
        relay.pay(address(wallet), address(usdt), supplier, 1 * USDT, "memo!", key.addr, deadline, sig); // memo
        vm.expectRevert(FuseboxRelay.BadSignature.selector);
        relay.pay(address(wallet), address(0), supplier, 1 * USDT, "memo", key.addr, deadline, sig); // token
        vm.expectRevert(FuseboxRelay.BadSignature.selector);
        relay.pay(address(wallet), address(usdt), supplier, 1 * USDT, "memo", key.addr, deadline + 1, sig); // deadline
        vm.expectRevert(FuseboxRelay.BadSignature.selector);
        relay.pay(address(wallet), address(usdt), supplier, 1 * USDT, "memo", agent, deadline, sig); // signer
        vm.stopPrank();
        assertEq(relay.nonces(key.addr), 0, "nothing consumed");
    }

    function test_a_signature_for_one_wallet_cannot_spend_from_another() public {
        address[] memory agents = new address[](1);
        agents[0] = key.addr;
        FuseboxWallet other = walletFactory.createWallet(owner, agents, bytes32("w2"));
        vm.prank(owner);
        other.setAgent(address(relay), true);
        uint256 deadline = block.timestamp + HOUR;
        bytes memory sig = _sign(key, wallet, supplier, 1 * USDT, "x", 0, deadline);
        vm.prank(relayer);
        vm.expectRevert(FuseboxRelay.BadSignature.selector);
        relay.pay(address(other), address(usdt), supplier, 1 * USDT, "x", key.addr, deadline, sig);
    }

    function test_a_signature_from_another_chain_is_void() public {
        uint256 deadline = block.timestamp + HOUR;
        bytes memory sig = _sign(key, wallet, supplier, 1 * USDT, "x", 0, deadline);
        vm.chainId(1);
        vm.prank(relayer);
        vm.expectRevert(FuseboxRelay.BadSignature.selector);
        relay.pay(address(wallet), address(usdt), supplier, 1 * USDT, "x", key.addr, deadline, sig);
    }

    function test_late_signatures_are_refused() public {
        uint256 deadline = block.timestamp + HOUR;
        bytes memory sig = _sign(key, wallet, supplier, 1 * USDT, "x", 0, deadline);
        vm.warp(deadline + 1);
        vm.prank(relayer);
        vm.expectRevert(abi.encodeWithSelector(FuseboxRelay.Expired.selector, deadline));
        relay.pay(address(wallet), address(usdt), supplier, 1 * USDT, "x", key.addr, deadline, sig);
    }

    function test_only_the_wallets_agents_can_sign() public {
        Vm.Wallet memory stranger = vm.createWallet("not an agent");
        uint256 deadline = block.timestamp + HOUR;
        bytes memory sig = _sign(stranger, wallet, supplier, 1 * USDT, "x", 0, deadline);
        vm.prank(relayer);
        vm.expectRevert(abi.encodeWithSelector(FuseboxRelay.NotAnAgent.selector, address(wallet), stranger.addr));
        relay.pay(address(wallet), address(usdt), supplier, 1 * USDT, "x", stranger.addr, deadline, sig);
    }

    function test_switching_an_agent_off_voids_what_it_signed() public {
        uint256 deadline = block.timestamp + HOUR;
        bytes memory sig = _sign(key, wallet, supplier, 1 * USDT, "signed before removal", 0, deadline);
        vm.prank(owner);
        wallet.setAgent(key.addr, false);
        vm.prank(relayer);
        vm.expectRevert(abi.encodeWithSelector(FuseboxRelay.NotAnAgent.selector, address(wallet), key.addr));
        relay.pay(address(wallet), address(usdt), supplier, 1 * USDT, "signed before removal", key.addr, deadline, sig);
    }

    function test_the_owner_switches_the_relay_off() public {
        vm.prank(owner);
        wallet.setAgent(address(relay), false);
        uint256 deadline = block.timestamp + HOUR;
        bytes memory sig = _sign(key, wallet, supplier, 1 * USDT, "x", 0, deadline);
        vm.prank(relayer);
        vm.expectRevert(FuseboxWallet.NotAgent.selector);
        relay.pay(address(wallet), address(usdt), supplier, 1 * USDT, "x", key.addr, deadline, sig);
    }

    function test_the_relay_cannot_pay_on_its_own() public {
        vm.prank(relayer);
        vm.expectRevert();
        relay.pay(address(wallet), address(usdt), relayer, 1 * USDT, "x", address(relay), block.timestamp, "");
        // and nobody can call the wallet as if they were the relay
        vm.prank(relayer);
        vm.expectRevert(FuseboxWallet.NotAgent.selector);
        wallet.pay(address(usdt), relayer, 1 * USDT, "x");
    }

    function test_a_starved_relay_reverts_instead_of_failing_a_fuse() public {
        uint256 deadline = block.timestamp + HOUR;
        bytes memory sig = _sign(key, wallet, supplier, 1 * USDT, "x", 0, deadline);
        vm.prank(relayer);
        (bool ok,) = address(relay).call{gas: 400_000}(
            abi.encodeCall(relay.pay, (address(wallet), address(usdt), supplier, 1 * USDT, "x", key.addr, deadline, sig))
        );
        assertFalse(ok, "too little gas reverts the whole call");
        assertEq(wallet.decisionCount(), 0, "no decision recorded");
        assertEq(relay.nonces(key.addr), 0, "the signature is still good");
        (bool allowed,) = _relay(wallet, supplier, 1 * USDT, "x", key.addr, deadline, sig);
        assertTrue(allowed);
    }

    /// @dev A relayer picks the gas. Whatever it picks, the outcome is either a clean revert (nothing recorded, the
    ///      signature still good) or the very same verdict a well-funded call gets: never a fuse marked as failed.
    function testFuzz_no_gas_limit_can_change_the_verdict(uint256 gasLimit) public {
        gasLimit = bound(gasLimit, 100_000, 3_000_000);
        uint256 deadline = block.timestamp + HOUR;
        bytes memory sig = _sign(key, wallet, supplier, 1 * USDT, "x", 0, deadline);
        vm.recordLogs();
        vm.prank(relayer);
        (bool ok,) = address(relay).call{gas: gasLimit}(
            abi.encodeCall(relay.pay, (address(wallet), address(usdt), supplier, 1 * USDT, "x", key.addr, deadline, sig))
        );
        if (!ok) {
            assertEq(wallet.decisionCount(), 0);
            assertEq(relay.nonces(key.addr), 0);
            return;
        }
        (bool allowed,, uint8[] memory status,,,) = lastDecision(vm.getRecordedLogs());
        assertTrue(allowed, "a payment that passes with ample gas passes with any gas that doesn't revert");
        for (uint256 i; i < status.length; ++i) assertEq(status[i], 0);
    }

    function test_the_signer_can_void_a_pending_signature() public {
        uint256 deadline = block.timestamp + HOUR;
        bytes memory sig = _sign(key, wallet, supplier, 1 * USDT, "x", 0, deadline);
        vm.prank(key.addr);
        relay.useNonce();
        vm.prank(relayer);
        vm.expectRevert(FuseboxRelay.BadSignature.selector);
        relay.pay(address(wallet), address(usdt), supplier, 1 * USDT, "x", key.addr, deadline, sig);
    }

    function test_a_smart_account_agent_signs_with_erc1271() public {
        Vm.Wallet memory op = vm.createWallet("smart account operator");
        SmartAgent sa = new SmartAgent(op.addr);
        vm.prank(owner);
        wallet.setAgent(address(sa), true);
        uint256 deadline = block.timestamp + HOUR;
        bytes memory sig = _sign(op, wallet, supplier, 2 * USDT, "from a smart account", 0, deadline);
        (bool allowed,) = _relay(wallet, supplier, 2 * USDT, "from a smart account", address(sa), deadline, sig);
        assertTrue(allowed);
        assertEq(relay.nonces(address(sa)), 1);
    }

    function _freezeSig(Vm.Wallet memory k, uint256 nonce, uint256 deadline) internal returns (bytes memory) {
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(k, relay.freezeDigest(address(wallet), nonce, deadline));
        return abi.encodePacked(r, s, v);
    }

    function test_the_agent_pulls_the_emergency_brake_without_gas() public {
        uint256 deadline = block.timestamp + HOUR;
        vm.prank(relayer);
        assertGt(relay.freeze(address(wallet), key.addr, deadline, _freezeSig(key, 0, deadline)), 0);
        assertFalse(pay(supplier, 1 * USDT), "frozen: the saved supplier is stopped too");
    }

    function test_an_approver_can_freeze_through_the_relay_and_a_stranger_cannot() public {
        Vm.Wallet memory seat = vm.createWallet("approver seat 1");
        vm.prank(owner);
        wallet.setApprovers([seat.addr, approver2, approver3]);
        uint256 deadline = block.timestamp + HOUR;
        Vm.Wallet memory stranger = vm.createWallet("stranger");
        bytes memory bad = _freezeSig(stranger, 0, deadline);
        vm.prank(relayer);
        vm.expectRevert(abi.encodeWithSelector(FuseboxRelay.NotAllowedToFreeze.selector, address(wallet), stranger.addr));
        relay.freeze(address(wallet), stranger.addr, deadline, bad);
        vm.prank(relayer);
        relay.freeze(address(wallet), seat.addr, deadline, _freezeSig(seat, 0, deadline));
        assertFalse(pay(supplier, 1 * USDT));
    }

    function test_a_freeze_signature_cannot_be_used_as_a_payment() public {
        uint256 deadline = block.timestamp + HOUR;
        bytes memory sig = _freezeSig(key, 0, deadline);
        vm.prank(relayer);
        vm.expectRevert(FuseboxRelay.BadSignature.selector);
        relay.pay(address(wallet), address(usdt), supplier, 1 * USDT, "", key.addr, deadline, sig);
    }

    function test_under_a_timelock_turning_gasless_on_waits_and_off_is_instant() public {
        FuseboxTimelockFactory f = new FuseboxTimelockFactory();
        vm.prank(owner);
        FuseboxTimelock tl = f.create(address(0), 1 days);
        vm.prank(owner);
        wallet.setAgent(address(relay), false);
        vm.prank(owner);
        wallet.transferOwnership(address(tl));
        vm.prank(owner);
        tl.acceptOwnership(address(wallet));
        // switching the relay on is adding an agent: queued for a day
        vm.prank(owner);
        uint256 id = tl.queue(address(wallet), 0, abi.encodeCall(FuseboxWallet.setAgent, (address(relay), true)));
        assertFalse(wallet.isAgent(address(relay)));
        vm.warp(block.timestamp + 1 days);
        vm.prank(owner);
        tl.execute(id);
        assertTrue(wallet.isAgent(address(relay)));
        // switching it off is instant
        vm.prank(owner);
        tl.removeAgent(address(wallet), address(relay));
        assertFalse(wallet.isAgent(address(relay)));
    }
}
