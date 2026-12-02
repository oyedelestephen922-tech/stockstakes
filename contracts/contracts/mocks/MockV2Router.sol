// SPDX-License-Identifier: MIT
pragma solidity 0.8.34;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";

/// @dev Test token: anyone can mint.
contract MockToken is ERC20 {
    constructor() ERC20("Mock STAKES", "STAKES") {}

    function mint(address to, uint256 amount) external {
        _mint(to, amount);
    }
}

/// @dev Test router: "sells" MockToken for native coin at a fixed rate (tokens per 1e18 wei).
contract MockV2Router {
    address public immutable WETH = address(0xE770);
    MockToken public immutable token;
    uint256 public rate;
    uint256 public received;

    constructor(MockToken token_, uint256 rate_) {
        token = token_;
        rate = rate_;
    }

    function setRate(uint256 rate_) external {
        rate = rate_;
    }

    function getAmountsOut(uint256 amountIn, address[] calldata path) external view returns (uint256[] memory amounts) {
        require(path.length == 2 && path[0] == WETH && path[1] == address(token), "PATH");
        amounts = new uint256[](2);
        amounts[0] = amountIn;
        amounts[1] = (amountIn * rate) / 1e18;
    }

    function swapExactETHForTokensSupportingFeeOnTransferTokens(
        uint256 amountOutMin,
        address[] calldata path,
        address to,
        uint256 deadline
    ) external payable {
        require(block.timestamp <= deadline, "EXPIRED");
        require(path.length == 2 && path[0] == WETH && path[1] == address(token), "PATH");
        uint256 out = (msg.value * rate) / 1e18;
        require(out >= amountOutMin, "INSUFFICIENT_OUTPUT_AMOUNT");
        received += msg.value;
        token.mint(to, out);
    }
}
