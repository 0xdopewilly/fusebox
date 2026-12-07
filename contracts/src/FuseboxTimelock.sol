// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @notice The owner controls of a Fusebox wallet that only ever make it stricter.
interface IFuseboxWalletTighten {
    function freeze() external returns (uint256 latched);
    function setPaused(bool paused_) external;
    function setAgent(address agent, bool enabled) external;
    function removePayee(address payee) external;
    function acceptOwnership() external;
}

/// @title FuseboxTimelock
/// @notice Owns Fusebox wallets so that nothing which loosens a wallet or moves its money happens at once.
///
///         - Tightening is instant: freeze every breaker or pause (owner or guardian), switch an agent off or drop a
///           payee (owner).
///         - Everything else (unfreeze, raise a cap, trust a payee, add an agent, move money, hand the wallet to
///           someone else, change this timelock) is queued in public and can run only after `delay`, within `GRACE`
///           after that. Until it runs, the owner or the guardian can cancel it.
///
///         So a stolen owner key cannot drain or loosen a wallet for `delay`, every attempt is an event anyone can
///         watch, and the guardian (or the owner) can freeze the wallet and cancel it. The fuses keep judging every
///         payment the agent makes in the meantime.
contract FuseboxTimelock {
    uint32 public constant MIN_DELAY = 5 minutes;
    uint32 public constant MAX_DELAY = 30 days;
    /// @notice How long a ready change stays runnable; after that it has to be queued again.
    uint32 public constant GRACE = 14 days;

    enum State {
        None,
        Queued,
        Done,
        Cancelled
    }

    struct Op {
        address target;
        uint64 eta;
        State state;
        uint256 value;
        bytes data;
    }

    address public owner;
    address public guardian;
    uint32 public delay;
    Op[] internal _ops;

    event Queued(uint256 indexed id, address indexed target, uint256 value, bytes data, uint64 eta);
    event Executed(uint256 indexed id, address indexed target, uint256 value, bytes data);
    event Cancelled(uint256 indexed id, address indexed by);
    event Tightened(address indexed wallet, bytes4 indexed action, address indexed by, address subject);
    event OwnerSet(address indexed owner);
    event GuardianSet(address indexed guardian);
    event DelaySet(uint32 delay);

    error NotOwner();
    error NotOwnerOrGuardian();
    error NotSelf();
    error ZeroAddress();
    error BadDelay(uint32 delay);
    error NotQueued(uint256 id);
    error TooEarly(uint256 id, uint64 eta);
    error Expired(uint256 id);
    error CallFailed(bytes reason);

    modifier onlyOwner() {
        if (msg.sender != owner) revert NotOwner();
        _;
    }

    modifier onlyOwnerOrGuardian() {
        if (msg.sender != owner && (msg.sender != guardian || guardian == address(0))) revert NotOwnerOrGuardian();
        _;
    }

    /// @dev The timelock's own settings change only through a queued call to itself.
    modifier onlySelf() {
        if (msg.sender != address(this)) revert NotSelf();
        _;
    }

    constructor(address owner_, address guardian_, uint32 delay_) {
        if (owner_ == address(0)) revert ZeroAddress();
        if (delay_ < MIN_DELAY || delay_ > MAX_DELAY) revert BadDelay(delay_);
        owner = owner_;
        guardian = guardian_;
        delay = delay_;
        emit OwnerSet(owner_);
        emit GuardianSet(guardian_);
        emit DelaySet(delay_);
    }

    receive() external payable {}

    // ---------------------------------------------------------------------------------------------
    // Instant: these only make a wallet stricter
    // ---------------------------------------------------------------------------------------------

    /// @notice Blow every breaker on `wallet` (or pause it if it has none). Owner or guardian.
    function freeze(address wallet) external onlyOwnerOrGuardian returns (uint256 latched) {
        latched = IFuseboxWalletTighten(wallet).freeze();
        emit Tightened(wallet, IFuseboxWalletTighten.freeze.selector, msg.sender, address(0));
    }

    /// @notice Pause `wallet`: every payment reverts before any fuse runs. Owner or guardian. Unpausing is queued.
    function pause(address wallet) external onlyOwnerOrGuardian {
        IFuseboxWalletTighten(wallet).setPaused(true);
        emit Tightened(wallet, IFuseboxWalletTighten.setPaused.selector, msg.sender, address(0));
    }

    /// @notice Switch an agent key off. Switching one on is queued.
    function removeAgent(address wallet, address agent) external onlyOwner {
        IFuseboxWalletTighten(wallet).setAgent(agent, false);
        emit Tightened(wallet, IFuseboxWalletTighten.setAgent.selector, msg.sender, agent);
    }

    /// @notice Drop a payee from the wallet's payee book. Adding one is queued.
    function removePayee(address wallet, address payee) external onlyOwner {
        IFuseboxWalletTighten(wallet).removePayee(payee);
        emit Tightened(wallet, IFuseboxWalletTighten.removePayee.selector, msg.sender, payee);
    }

    /// @notice Take over a wallet whose owner named this timelock as the next owner (the wallet's two-step handover).
    function acceptOwnership(address wallet) external onlyOwner {
        IFuseboxWalletTighten(wallet).acceptOwnership();
        emit Tightened(wallet, IFuseboxWalletTighten.acceptOwnership.selector, msg.sender, address(this));
    }

    // ---------------------------------------------------------------------------------------------
    // Queued: everything else
    // ---------------------------------------------------------------------------------------------

    /// @notice Queue a call (usually to a wallet this timelock owns). It can run after `delay`.
    function queue(address target, uint256 value, bytes calldata data) external onlyOwner returns (uint256 id) {
        if (target == address(0)) revert ZeroAddress();
        uint64 eta = uint64(block.timestamp) + delay;
        id = _ops.length;
        _ops.push(Op({target: target, eta: eta, state: State.Queued, value: value, data: data}));
        emit Queued(id, target, value, data, eta);
    }

    /// @notice Run a queued call once its delay has passed (and before it expires).
    function execute(uint256 id) external payable onlyOwner returns (bytes memory result) {
        Op storage o = _opAt(id);
        if (o.state != State.Queued) revert NotQueued(id);
        if (block.timestamp < o.eta) revert TooEarly(id, o.eta);
        if (block.timestamp > uint256(o.eta) + GRACE) revert Expired(id);
        o.state = State.Done;
        bool ok;
        (ok, result) = o.target.call{value: o.value}(o.data);
        if (!ok) revert CallFailed(result);
        emit Executed(id, o.target, o.value, o.data);
    }

    /// @notice Cancel a queued call. Owner or guardian.
    function cancel(uint256 id) external onlyOwnerOrGuardian {
        Op storage o = _opAt(id);
        if (o.state != State.Queued) revert NotQueued(id);
        o.state = State.Cancelled;
        emit Cancelled(id, msg.sender);
    }

    // ---------------------------------------------------------------------------------------------
    // The timelock's own settings (only through `queue` on this contract)
    // ---------------------------------------------------------------------------------------------

    function setOwner(address owner_) external onlySelf {
        if (owner_ == address(0)) revert ZeroAddress();
        owner = owner_;
        emit OwnerSet(owner_);
    }

    /// @notice Zero removes the guardian.
    function setGuardian(address guardian_) external onlySelf {
        guardian = guardian_;
        emit GuardianSet(guardian_);
    }

    function setDelay(uint32 delay_) external onlySelf {
        if (delay_ < MIN_DELAY || delay_ > MAX_DELAY) revert BadDelay(delay_);
        delay = delay_;
        emit DelaySet(delay_);
    }

    // ---------------------------------------------------------------------------------------------
    // Views
    // ---------------------------------------------------------------------------------------------

    function opCount() external view returns (uint256) {
        return _ops.length;
    }

    function op(uint256 id) external view returns (Op memory) {
        return _opAt(id);
    }

    /// @notice Every call ever queued, oldest first (a timelock holds a handful; the app reads them all).
    function ops() external view returns (Op[] memory) {
        return _ops;
    }

    function _opAt(uint256 id) internal view returns (Op storage) {
        if (id >= _ops.length) revert NotQueued(id);
        return _ops[id];
    }
}

/// @title FuseboxTimelockFactory
/// @notice Makes a FuseboxTimelock owned by the caller, so the app and the explorer can find every one by its event.
contract FuseboxTimelockFactory {
    /// @notice True for every timelock this factory made: how the app knows a wallet's owner is a genuine one.
    mapping(address => bool) public isTimelock;

    event TimelockCreated(address indexed timelock, address indexed owner, address indexed guardian, uint32 delay);

    function create(address guardian, uint32 delay) external returns (FuseboxTimelock t) {
        t = new FuseboxTimelock(msg.sender, guardian, delay);
        isTimelock[address(t)] = true;
        emit TimelockCreated(address(t), msg.sender, guardian, delay);
    }
}
