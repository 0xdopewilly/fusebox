// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {EIP712} from "@openzeppelin/contracts/utils/cryptography/EIP712.sol";
import {SignatureChecker} from "@openzeppelin/contracts/utils/cryptography/SignatureChecker.sol";

/// @notice The parts of a Fusebox wallet (v1 or v2) the relay uses.
interface IFuseboxRelayed {
    function isAgent(address who) external view returns (bool);
    function owner() external view returns (address);
    function approvers() external view returns (address[3] memory);
    function pay(address token, address to, uint256 amount, string calldata memo)
        external
        returns (bool allowed, uint256 decisionId);
    function freeze() external returns (uint256 latched);
}

/// @title FuseboxRelay
/// @notice Gasless agents. An agent key signs a payment (EIP-712) instead of sending it; anyone can submit the
///         signature and pay the gas. One relay serves every Fusebox wallet, and it adds no new trust:
///
///         - The wallet's owner turns it on by making the relay one of the wallet's agents, and off the same way.
///         - The signer must be one of the wallet's agents at the moment the payment runs, so switching an agent
///           key off also voids everything it signed and hasn't been sent yet.
///         - The relay calls the wallet's own `pay`, so every fuse judges a relayed payment exactly as it judges
///           one the agent sends itself, and the Decision is recorded the same way.
///         - Each signature names the wallet, token, payee, amount and memo, carries the signer's next nonce and
///           a deadline, and is bound to this contract on this chain. It can be used once.
///
///         The agent can also freeze the wallet with a signature, so the emergency brake needs no gas either.
contract FuseboxRelay is EIP712 {
    bytes32 public constant PAY_TYPEHASH = keccak256(
        "Pay(address wallet,address token,address to,uint256 amount,string memo,uint256 nonce,uint256 deadline)"
    );
    bytes32 public constant FREEZE_TYPEHASH = keccak256("Freeze(address wallet,uint256 nonce,uint256 deadline)");

    /// @notice The next nonce of each signer: one sequence per key, across all wallets.
    mapping(address => uint256) public nonces;

    event Relayed(
        address indexed wallet,
        address indexed signer,
        address indexed relayer,
        uint256 decisionId,
        bool allowed,
        uint256 nonce
    );
    event RelayedFreeze(address indexed wallet, address indexed signer, address indexed relayer, uint256 nonce);
    event NonceUsed(address indexed signer, uint256 nonce);

    error Expired(uint256 deadline);
    error BadSignature();
    error NotAnAgent(address wallet, address signer);
    error NotAllowedToFreeze(address wallet, address signer);

    constructor() EIP712("FuseboxRelay", "1") {}

    /// @notice Submit a payment an agent signed. The wallet's fuses decide it; the caller pays only the gas.
    /// @param signer The agent key (an EOA, or a contract that validates signatures with ERC-1271).
    function pay(
        address wallet,
        address token,
        address to,
        uint256 amount,
        string calldata memo,
        address signer,
        uint256 deadline,
        bytes calldata signature
    ) external returns (bool allowed, uint256 decisionId) {
        if (block.timestamp > deadline) revert Expired(deadline);
        uint256 nonce = nonces[signer]++;
        bytes32 digest = payDigest(wallet, token, to, amount, memo, nonce, deadline);
        if (!SignatureChecker.isValidSignatureNow(signer, digest, signature)) revert BadSignature();
        if (!IFuseboxRelayed(wallet).isAgent(signer)) revert NotAnAgent(wallet, signer);
        (allowed, decisionId) = IFuseboxRelayed(wallet).pay(token, to, amount, memo);
        emit Relayed(wallet, signer, msg.sender, decisionId, allowed, nonce);
    }

    /// @notice Submit a freeze signed by the wallet's agent, owner or an approver: every breaker blows at once.
    function freeze(address wallet, address signer, uint256 deadline, bytes calldata signature)
        external
        returns (uint256 latched)
    {
        if (block.timestamp > deadline) revert Expired(deadline);
        uint256 nonce = nonces[signer]++;
        bytes32 digest = _hashTypedDataV4(keccak256(abi.encode(FREEZE_TYPEHASH, wallet, nonce, deadline)));
        if (!SignatureChecker.isValidSignatureNow(signer, digest, signature)) revert BadSignature();
        if (!_mayFreeze(IFuseboxRelayed(wallet), signer)) revert NotAllowedToFreeze(wallet, signer);
        latched = IFuseboxRelayed(wallet).freeze();
        emit RelayedFreeze(wallet, signer, msg.sender, nonce);
    }

    /// @notice Skip your next nonce, voiding any signature made with it that hasn't been submitted.
    function useNonce() external {
        emit NonceUsed(msg.sender, nonces[msg.sender]++);
    }

    /// @notice The EIP-712 digest an agent signs for a payment.
    function payDigest(
        address wallet,
        address token,
        address to,
        uint256 amount,
        string calldata memo,
        uint256 nonce,
        uint256 deadline
    ) public view returns (bytes32) {
        return _hashTypedDataV4(
            keccak256(abi.encode(PAY_TYPEHASH, wallet, token, to, amount, keccak256(bytes(memo)), nonce, deadline))
        );
    }

    /// @notice The EIP-712 digest a freeze is signed over.
    function freezeDigest(address wallet, uint256 nonce, uint256 deadline) external view returns (bytes32) {
        return _hashTypedDataV4(keccak256(abi.encode(FREEZE_TYPEHASH, wallet, nonce, deadline)));
    }

    function domainSeparator() external view returns (bytes32) {
        return _domainSeparatorV4();
    }

    function _mayFreeze(IFuseboxRelayed w, address signer) internal view returns (bool) {
        if (w.isAgent(signer) || w.owner() == signer) return true;
        address[3] memory seats = w.approvers();
        for (uint256 i; i < 3; ++i) {
            if (seats[i] != address(0) && seats[i] == signer) return true;
        }
        return false;
    }
}
