// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;
/// @notice Buyer locks ETH; the seller can claim after the deadline unless the buyer refunds first.
contract TimeEscrow {
    address public immutable buyer;
    address payable public immutable seller;
    uint256 public immutable releaseAt;
    bool public done;
    constructor(address payable s, uint256 delay) payable { buyer = msg.sender; seller = s; releaseAt = block.timestamp + delay; }
    function claim() external {
        require(msg.sender == seller && block.timestamp >= releaseAt && !done, "not yet");
        done = true;
        (bool ok, ) = seller.call{value: address(this).balance}("");
        require(ok, "send");
    }
    function refund() external {
        require(msg.sender == buyer && block.timestamp < releaseAt && !done, "late");
        done = true;
        (bool ok, ) = payable(buyer).call{value: address(this).balance}("");
        require(ok, "send");
    }
}
