// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

interface IBlockBidRefund {
    function withdrawRefund(uint256 auctionId) external;
    function commitBid(uint256 auctionId, bytes32 commitment) external payable;
    function revealBid(uint256 auctionId, uint256 bidValue, string calldata salt) external;
}

/// @dev Test-only helper. It tries to re-enter withdrawRefund when receiving ETH.
contract ReentrancyProbe {
    IBlockBidRefund public immutable target;
    uint256 public auctionId;
    uint256 public nestedAttempts;
    uint256 public blockedNestedCalls;
    address public immutable owner;

    constructor(address targetAddress) {
        target = IBlockBidRefund(targetAddress);
        owner = msg.sender;
    }

    function commit(uint256 id, bytes32 commitment) external payable {
        require(msg.sender == owner, "Only owner");
        target.commitBid{value: msg.value}(id, commitment);
    }

    function reveal(uint256 id, uint256 bidValue, string calldata salt) external {
        require(msg.sender == owner, "Only owner");
        target.revealBid(id, bidValue, salt);
    }

    function triggerWithdraw(uint256 id) external {
        require(msg.sender == owner, "Only owner");
        auctionId = id;
        target.withdrawRefund(id);
    }

    receive() external payable {
        nestedAttempts += 1;
        try target.withdrawRefund(auctionId) {
            // A successful nested call would indicate the guard did not block re-entry.
        } catch {
            blockedNestedCalls += 1;
        }
    }
}
