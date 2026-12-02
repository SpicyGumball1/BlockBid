// SPDX-License-Identifier: MIT
// !!! SENGAJA RENTAN: salinan kontrak ASLI hanya untuk PoC/pembelajaran. JANGAN DI-DEPLOY. !!!
pragma solidity ^0.8.24;

import {AccessControl} from "@openzeppelin/contracts/access/AccessControl.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";

/// @title BlockBidAuction
/// @notice Educational sealed-bid auction using commit-reveal and pull payments.
/// @dev Chain state is public. Viewer role gates dApp helper reads, not raw blockchain data.
contract BlockBidAuctionVulnerable is AccessControl, ReentrancyGuard {
    bytes32 public constant ADMIN_ROLE = keccak256("ADMIN_ROLE");
    bytes32 public constant SELLER_ROLE = keccak256("SELLER_ROLE");
    bytes32 public constant BIDDER_ROLE = keccak256("BIDDER_ROLE");
    bytes32 public constant VIEWER_ROLE = keccak256("VIEWER_ROLE");

    uint64 public constant MIN_PHASE_DURATION = 60;
    uint64 public constant MAX_PHASE_DURATION = 30 days;
    uint64 public constant MIN_START_LEAD = 60;
    uint256 public constant MAX_ITEM_NAME_LENGTH = 80;
    uint256 public constant MAX_METADATA_URI_LENGTH = 512;

    struct Auction {
        uint256 id;
        address seller;
        string itemName;
        string metadataURI;
        uint256 reservePrice;
        uint64 startAt;
        uint64 commitDuration;
        uint64 revealDuration;
        uint256 bidderCount;
        uint256 highestBid;
        address highestBidder;
        uint256 totalUnrevealedDeposits;
        bool finalized;
        bool cancelled;
        bool deleted;
    }

    struct Bid {
        bytes32 commitment;
        uint256 deposit;
        bool committed;
        bool revealed;
        bool valid;
        bool noWinnerRefundClaimed;
    }

    uint256 private _nextAuctionId = 1;
    mapping(uint256 => Auction) private _auctions;
    mapping(uint256 => mapping(address => Bid)) private _bids;
    mapping(uint256 => mapping(address => uint256)) private _pendingRefunds;
    mapping(uint256 => uint256) private _sellerProceeds;

    event AuctionCreated(uint256 indexed auctionId, address indexed seller, string itemName, uint256 reservePrice);
    event AuctionUpdated(uint256 indexed auctionId, string itemName, uint256 reservePrice);
    event AuctionSoftDeleted(uint256 indexed auctionId, address indexed seller);
    event AuctionCancelled(uint256 indexed auctionId, address indexed seller);
    event BidCommitted(uint256 indexed auctionId, address indexed bidder, bytes32 commitment, uint256 deposit);
    event BidRevealed(uint256 indexed auctionId, address indexed bidder, uint256 value, bool valid);
    event HighestBidIncreased(uint256 indexed auctionId, address indexed bidder, uint256 value);
    event AuctionFinalized(uint256 indexed auctionId, address indexed winner, uint256 winningBid, uint256 forfeitedDeposits);
    event RefundWithdrawn(uint256 indexed auctionId, address indexed bidder, uint256 amount);
    event SellerProceedsWithdrawn(uint256 indexed auctionId, address indexed seller, uint256 amount);
    event RoleSelfRegistered(address indexed account, bytes32 indexed role);

    constructor() {
        _grantRole(DEFAULT_ADMIN_ROLE, msg.sender);
        _grantRole(ADMIN_ROLE, msg.sender);
        _setRoleAdmin(SELLER_ROLE, ADMIN_ROLE);
        _setRoleAdmin(BIDDER_ROLE, ADMIN_ROLE);
        _setRoleAdmin(VIEWER_ROLE, ADMIN_ROLE);
        _grantRole(SELLER_ROLE, msg.sender);
        _grantRole(BIDDER_ROLE, msg.sender);
        _grantRole(VIEWER_ROLE, msg.sender);
    }

    modifier auctionExists(uint256 auctionId) {
        require(auctionId > 0 && auctionId < _nextAuctionId, "Auction does not exist");
        _;
    }

    function registerAsBidder() external {
        _grantRole(BIDDER_ROLE, msg.sender);
        emit RoleSelfRegistered(msg.sender, BIDDER_ROLE);
    }

    function registerAsViewer() external {
        _grantRole(VIEWER_ROLE, msg.sender);
        emit RoleSelfRegistered(msg.sender, VIEWER_ROLE);
    }

    function createAuction(
        string calldata itemName,
        string calldata metadataURI,
        uint256 reservePrice,
        uint64 startAt,
        uint64 commitDuration,
        uint64 revealDuration
    ) external onlyRole(SELLER_ROLE) returns (uint256 auctionId) {
        _validateAuctionInput(itemName, metadataURI, reservePrice, startAt, commitDuration, revealDuration);
        auctionId = _nextAuctionId++;
        Auction storage a = _auctions[auctionId];
        a.id = auctionId;
        a.seller = msg.sender;
        a.itemName = itemName;
        a.metadataURI = metadataURI;
        a.reservePrice = reservePrice;
        a.startAt = startAt;
        a.commitDuration = commitDuration;
        a.revealDuration = revealDuration;
        emit AuctionCreated(auctionId, msg.sender, itemName, reservePrice);
    }

    function updateAuction(
        uint256 auctionId,
        string calldata itemName,
        string calldata metadataURI,
        uint256 reservePrice,
        uint64 startAt,
        uint64 commitDuration,
        uint64 revealDuration
    ) external onlyRole(SELLER_ROLE) auctionExists(auctionId) {
        Auction storage a = _auctions[auctionId];
        require(a.seller == msg.sender, "Not auction seller");
        require(!a.cancelled && !a.deleted && !a.finalized, "Auction is closed");
        require(block.timestamp < a.startAt, "Auction already started");
        require(a.bidderCount == 0, "Auction has bids");
        _validateAuctionInput(itemName, metadataURI, reservePrice, startAt, commitDuration, revealDuration);
        a.itemName = itemName;
        a.metadataURI = metadataURI;
        a.reservePrice = reservePrice;
        a.startAt = startAt;
        a.commitDuration = commitDuration;
        a.revealDuration = revealDuration;
        emit AuctionUpdated(auctionId, itemName, reservePrice);
    }

    /// @notice Soft-delete an auction before it starts; blockchain history remains immutable.
    function deleteAuction(uint256 auctionId) external onlyRole(SELLER_ROLE) auctionExists(auctionId) {
        Auction storage a = _auctions[auctionId];
        require(a.seller == msg.sender, "Not auction seller");
        require(!a.deleted && !a.cancelled && !a.finalized, "Auction is closed");
        require(block.timestamp < a.startAt, "Auction already started");
        require(a.bidderCount == 0, "Auction has bids");
        a.deleted = true;
        emit AuctionSoftDeleted(auctionId, msg.sender);
    }

    function cancelAuction(uint256 auctionId) external onlyRole(SELLER_ROLE) auctionExists(auctionId) {
        Auction storage a = _auctions[auctionId];
        require(a.seller == msg.sender, "Not auction seller");
        require(!a.cancelled && !a.deleted && !a.finalized, "Auction is closed");
        require(block.timestamp < a.startAt, "Auction already started");
        require(a.bidderCount == 0, "Auction has bids");
        a.cancelled = true;
        emit AuctionCancelled(auctionId, msg.sender);
    }

    function getCommitHash(
        uint256 auctionId,
        address bidder,
        uint256 bidValue,
        string calldata salt
    ) external view auctionExists(auctionId) returns (bytes32) {
        return keccak256(abi.encode(auctionId, bidder, bidValue, salt, block.chainid, address(this)));
    }

    function commitBid(uint256 auctionId, bytes32 commitment)
        external payable onlyRole(BIDDER_ROLE) auctionExists(auctionId)
    {
        Auction storage a = _auctions[auctionId];
        require(!a.cancelled && !a.deleted && !a.finalized, "Auction is closed");
        uint256 commitEnd = uint256(a.startAt) + uint256(a.commitDuration);
        require(block.timestamp >= a.startAt && block.timestamp < commitEnd, "Not in commit phase");
        require(commitment != bytes32(0), "Empty commitment");
        require(msg.value >= a.reservePrice, "Deposit below reserve price");
        Bid storage b = _bids[auctionId][msg.sender];
        require(!b.committed, "Already committed");
        b.commitment = commitment;
        b.deposit = msg.value;
        b.committed = true;
        a.bidderCount += 1;
        a.totalUnrevealedDeposits += msg.value;
        emit BidCommitted(auctionId, msg.sender, commitment, msg.value);
    }

    function revealBid(uint256 auctionId, uint256 bidValue, string calldata salt)
        external onlyRole(BIDDER_ROLE) auctionExists(auctionId)
    {
        Auction storage a = _auctions[auctionId];
        require(!a.cancelled && !a.deleted && !a.finalized, "Auction is closed");
        uint256 commitEnd = uint256(a.startAt) + uint256(a.commitDuration);
        uint256 revealEnd = commitEnd + uint256(a.revealDuration);
        require(block.timestamp >= commitEnd && block.timestamp < revealEnd, "Not in reveal phase");
        Bid storage b = _bids[auctionId][msg.sender];
        require(b.committed, "No commitment found");
        require(!b.revealed, "Already revealed");
        bytes32 expected = keccak256(abi.encode(auctionId, msg.sender, bidValue, salt, block.chainid, address(this)));
        require(expected == b.commitment, "Value or salt does not match commitment");

        b.revealed = true;
        a.totalUnrevealedDeposits -= b.deposit;
        bool valid = bidValue >= a.reservePrice && bidValue <= b.deposit;
        b.valid = valid;

        if (!valid) {
            _pendingRefunds[auctionId][msg.sender] += b.deposit;
        } else {
            // Return unused escrow immediately; only the bid amount remains locked.
            _pendingRefunds[auctionId][msg.sender] += b.deposit - bidValue;
            if (bidValue > a.highestBid) {
                if (a.highestBidder != address(0)) {
                    _pendingRefunds[auctionId][a.highestBidder] += a.highestBid;
                }
                a.highestBid = bidValue;
                a.highestBidder = msg.sender;
                emit HighestBidIncreased(auctionId, msg.sender, bidValue);
            } else {
                // Equal bids keep the earlier valid reveal as winner.
                _pendingRefunds[auctionId][msg.sender] += bidValue;
            }
        }
        emit BidRevealed(auctionId, msg.sender, bidValue, valid);
    }

    /// @notice Anyone may finalize after reveal; funds are credited, never pushed in this function.
    function finalizeAuction(uint256 auctionId) external auctionExists(auctionId) {
        Auction storage a = _auctions[auctionId];
        require(!a.cancelled && !a.deleted, "Auction is cancelled or deleted");
        require(!a.finalized, "Already finalized");
        uint256 revealEnd = uint256(a.startAt) + uint256(a.commitDuration) + uint256(a.revealDuration);
        require(block.timestamp >= revealEnd, "Reveal phase not over");
        a.finalized = true;
        uint256 forfeited;
        if (a.highestBidder != address(0)) {
            forfeited = a.totalUnrevealedDeposits;
            _sellerProceeds[auctionId] += a.highestBid + forfeited;
            a.totalUnrevealedDeposits = 0;
        }
        emit AuctionFinalized(auctionId, a.highestBidder, a.highestBid, forfeited);
    }

    /// @notice In a no-winner auction, each non-revealing bidder claims their own deposit.
    function claimNoWinnerRefund(uint256 auctionId) external auctionExists(auctionId) {
        Auction storage a = _auctions[auctionId];
        require(a.finalized, "Auction not finalized");
        require(a.highestBidder == address(0), "Auction has a winner");
        Bid storage b = _bids[auctionId][msg.sender];
        require(b.committed && !b.revealed, "No unclaimed deposit");
        require(!b.noWinnerRefundClaimed, "Refund already claimed");
        b.noWinnerRefundClaimed = true;
        a.totalUnrevealedDeposits -= b.deposit;
        _pendingRefunds[auctionId][msg.sender] += b.deposit;
    }

    function withdrawRefund(uint256 auctionId) external nonReentrant auctionExists(auctionId) {
        uint256 amount = _pendingRefunds[auctionId][msg.sender];
        require(amount > 0, "Nothing to withdraw");
        _pendingRefunds[auctionId][msg.sender] = 0; // Effects before interaction (CEI).
        (bool sent, ) = payable(msg.sender).call{value: amount}("");
        require(sent, "Refund transfer failed");
        emit RefundWithdrawn(auctionId, msg.sender, amount);
    }

    function withdrawSellerProceeds(uint256 auctionId)
        external nonReentrant auctionExists(auctionId)
    {
        Auction storage a = _auctions[auctionId];
        require(a.seller == msg.sender, "Not auction seller");
        require(a.finalized, "Auction not finalized");
        uint256 amount = _sellerProceeds[auctionId];
        require(amount > 0, "Nothing to withdraw");
        _sellerProceeds[auctionId] = 0; // Effects before interaction (CEI).
        (bool sent, ) = payable(msg.sender).call{value: amount}("");
        require(sent, "Seller transfer failed");
        emit SellerProceedsWithdrawn(auctionId, msg.sender, amount);
    }

    function getAuctionCount() external view onlyRole(VIEWER_ROLE) returns (uint256) {
        return _nextAuctionId - 1;
    }

    function getAuction(uint256 auctionId)
        external view onlyRole(VIEWER_ROLE) auctionExists(auctionId) returns (Auction memory)
    {
        return _auctions[auctionId];
    }

    function getMyBid(uint256 auctionId)
        external view onlyRole(BIDDER_ROLE) auctionExists(auctionId) returns (Bid memory)
    {
        return _bids[auctionId][msg.sender];
    }

    function getMyRefund(uint256 auctionId) external view returns (uint256) {
        return _pendingRefunds[auctionId][msg.sender];
    }

    function getSellerProceeds(uint256 auctionId) external view returns (uint256) {
        return _sellerProceeds[auctionId];
    }

    function _validateAuctionInput(
        string memory itemName,
        string memory metadataURI,
        uint256 reservePrice,
        uint64 startAt,
        uint64 commitDuration,
        uint64 revealDuration
    ) private view {
        require(bytes(itemName).length > 0 && bytes(itemName).length <= MAX_ITEM_NAME_LENGTH, "Invalid item name");
        require(bytes(metadataURI).length <= MAX_METADATA_URI_LENGTH, "Metadata URI too long");
        require(reservePrice > 0, "Reserve price must be positive");
        require(uint256(startAt) >= block.timestamp + MIN_START_LEAD, "Start time too soon");
        require(commitDuration >= MIN_PHASE_DURATION && commitDuration <= MAX_PHASE_DURATION, "Invalid commit duration");
        require(revealDuration >= MIN_PHASE_DURATION && revealDuration <= MAX_PHASE_DURATION, "Invalid reveal duration");
    }
}
