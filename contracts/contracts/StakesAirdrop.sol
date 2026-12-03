// SPDX-License-Identifier: MIT
pragma solidity 0.8.34;

import {Ownable, Ownable2Step} from "@openzeppelin/contracts/access/Ownable2Step.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {MerkleProof} from "@openzeppelin/contracts/utils/cryptography/MerkleProof.sol";

/**
 * @title StakesAirdrop
 * @notice Merkle airdrops of $STAKES to ElyStakes players and $STAKES holders.
 *
 * Each campaign is one recipient list, published as a Merkle root. A recipient
 * (or anyone on their behalf) claims with a proof; tokens always go to the
 * listed address. Each campaign is funded in full when it is created, so every
 * listed claim is always payable.
 *
 * - The token is set once (when $STAKES launches) and can never change.
 * - A campaign's root and amounts can never change once created.
 * - After a campaign's deadline, only its unclaimed remainder can be swept, to
 *   the address the owner names. Tokens of other campaigns are never touched.
 *
 * Leaves match OpenZeppelin's StandardMerkleTree with types
 * ["uint256", "address", "uint256"] = (index, account, amount):
 *   leaf = keccak256(bytes.concat(keccak256(abi.encode(index, account, amount))))
 */
contract StakesAirdrop is Ownable2Step, ReentrancyGuard {
    using SafeERC20 for IERC20;

    struct Campaign {
        bytes32 root;
        uint64 deadline; // claims accepted until this unix time (inclusive)
        bool swept;
        uint256 total; // tokens funded for this campaign
        uint256 claimed; // tokens claimed so far
    }

    /// @notice $STAKES. Zero until it is set.
    IERC20 public token;
    Campaign[] internal _campaigns;
    mapping(uint256 campaignId => mapping(uint256 wordIndex => uint256 bits)) internal _claimedBits;

    event TokenSet(address indexed token);
    event CampaignCreated(uint256 indexed id, bytes32 root, uint256 total, uint64 deadline, string uri);
    event Claimed(uint256 indexed id, uint256 index, address indexed account, uint256 amount);
    event Swept(uint256 indexed id, address indexed to, uint256 amount);

    error TokenAlreadySet();
    error TokenNotSet();
    error InvalidParam();
    error UnknownCampaign();
    error CampaignEnded();
    error CampaignActive();
    error AlreadyClaimed();
    error InvalidProof();
    error AlreadySwept();
    error ExceedsCampaign();

    constructor(address owner_) Ownable(owner_) {}

    // ------------------------------------------------------------------ admin

    /// @notice Set $STAKES. Once only.
    function setToken(address token_) external onlyOwner {
        if (address(token) != address(0)) revert TokenAlreadySet();
        if (token_ == address(0)) revert InvalidParam();
        token = IERC20(token_);
        emit TokenSet(token_);
    }

    /**
     * @notice Publish a recipient list and fund it in one step: pulls `total`
     *         $STAKES from the caller (approve this contract first).
     * @param root     Merkle root of (index, account, amount) leaves.
     * @param total    Sum of every amount in the list.
     * @param deadline Last unix time claims are accepted.
     * @param uri      Where the list and proofs are published (e.g. the site's JSON), for transparency.
     */
    function createCampaign(bytes32 root, uint256 total, uint64 deadline, string calldata uri)
        external
        onlyOwner
        nonReentrant
        returns (uint256 id)
    {
        if (address(token) == address(0)) revert TokenNotSet();
        if (root == bytes32(0) || total == 0 || deadline <= block.timestamp) revert InvalidParam();
        id = _campaigns.length;
        _campaigns.push(Campaign({root: root, deadline: deadline, swept: false, total: total, claimed: 0}));
        token.safeTransferFrom(msg.sender, address(this), total);
        emit CampaignCreated(id, root, total, deadline, uri);
    }

    /// @notice After a campaign's deadline, return what nobody claimed.
    function sweep(uint256 id, address to) external onlyOwner nonReentrant {
        Campaign storage c = _campaign(id);
        if (block.timestamp <= c.deadline) revert CampaignActive();
        if (c.swept) revert AlreadySwept();
        if (to == address(0)) revert InvalidParam();
        c.swept = true;
        uint256 amount = c.total - c.claimed;
        token.safeTransfer(to, amount);
        emit Swept(id, to, amount);
    }

    // ------------------------------------------------------------------ claim

    /// @notice Claim `amount` for `account` from campaign `id`. Anyone may submit; tokens go to `account`.
    function claim(uint256 id, uint256 index, address account, uint256 amount, bytes32[] calldata proof)
        external
        nonReentrant
    {
        Campaign storage c = _campaign(id);
        if (block.timestamp > c.deadline || c.swept) revert CampaignEnded();
        if (isClaimed(id, index)) revert AlreadyClaimed();
        bytes32 leaf = keccak256(bytes.concat(keccak256(abi.encode(index, account, amount))));
        if (!MerkleProof.verifyCalldata(proof, c.root, leaf)) revert InvalidProof();

        // A campaign can never pay out more than it was funded with, even if its list were wrong.
        if (c.claimed + amount > c.total) revert ExceedsCampaign();
        _claimedBits[id][index >> 8] |= 1 << (index & 0xff);
        c.claimed += amount;
        token.safeTransfer(account, amount);
        emit Claimed(id, index, account, amount);
    }

    // ------------------------------------------------------------------ views

    function isClaimed(uint256 id, uint256 index) public view returns (bool) {
        return _claimedBits[id][index >> 8] & (1 << (index & 0xff)) != 0;
    }

    function campaignCount() external view returns (uint256) {
        return _campaigns.length;
    }

    function campaign(uint256 id) external view returns (Campaign memory) {
        return _campaign(id);
    }

    function _campaign(uint256 id) internal view returns (Campaign storage) {
        if (id >= _campaigns.length) revert UnknownCampaign();
        return _campaigns[id];
    }
}
