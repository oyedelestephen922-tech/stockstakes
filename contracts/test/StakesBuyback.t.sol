// SPDX-License-Identifier: MIT
pragma solidity 0.8.34;

import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {Base} from "./Base.t.sol";
import {StakesBuyback} from "../contracts/StakesBuyback.sol";
import {StakesRounds} from "../contracts/StakesRounds.sol";
import {MockToken, MockV2Router} from "../contracts/mocks/MockV2Router.sol";

contract StakesBuybackTest is Base {
    address internal constant DEAD = 0x000000000000000000000000000000000000dEaD;

    StakesBuyback internal buyback;
    MockToken internal stakes;
    MockV2Router internal router;
    address internal operator = makeAddr("operator");

    function setUp() public override {
        super.setUp();
        buyback = new StakesBuyback(owner, operator, 5 ether);
        stakes = new MockToken();
        router = new MockV2Router(stakes, 1000e18); // 1 HYPE buys 1000 $STAKES
        // Real wiring: the round contract's fee sink is the buyback contract.
        rounds = new StakesRounds(owner, oracle, payable(address(buyback)), 300, 60, 0.001 ether, 10 ether);
        bytes32[] memory ms = new bytes32[](1);
        ms[0] = NVDA;
        vm.prank(owner);
        rounds.listMarkets(ms, true);
    }

    function _configure() internal {
        vm.startPrank(owner);
        buyback.setToken(address(stakes));
        buyback.setRouter(address(router));
        vm.stopPrank();
    }

    function test_FeesFromRoundsArriveAndBuyAndBurn() public {
        uint64 r = _enter(alice, NVDA, 9000, 1 ether);
        _enter(bob, NVDA, 1000, 1 ether);
        _settlePrices(NVDA, r, 100e8, 101e8);
        _claim(alice, r, NVDA);
        uint256 fees = rounds.feesAccrued();
        assertGt(fees, 0);

        vm.prank(carol);
        rounds.sendFees();
        assertEq(address(buyback).balance, fees);

        _configure();
        vm.prank(operator);
        uint256 burned = buyback.buybackAndBurn(0, (fees * 1000) - 1);
        assertEq(burned, fees * 1000);
        assertEq(stakes.balanceOf(DEAD), burned);
        assertEq(address(buyback).balance, 0);
        assertEq(buyback.totalSpent(), fees);
        assertEq(buyback.totalBurned(), burned);
    }

    function test_FeesWaitUntilConfigured() public {
        vm.deal(address(this), 3 ether);
        (bool ok,) = address(buyback).call{value: 3 ether}("");
        assertTrue(ok);
        vm.prank(owner);
        vm.expectRevert(StakesBuyback.NotConfigured.selector);
        buyback.buybackAndBurn(0, 0);
        assertEq(address(buyback).balance, 3 ether);
    }

    function test_OnlyOwnerOrOperatorCanBuy() public {
        _configure();
        vm.deal(address(buyback), 1 ether);
        vm.prank(alice);
        vm.expectRevert(StakesBuyback.NotAuthorized.selector);
        buyback.buybackAndBurn(0, 0);
        vm.prank(owner);
        buyback.buybackAndBurn(0.5 ether, 0);
        vm.prank(operator);
        buyback.buybackAndBurn(0.5 ether, 0);
        assertEq(stakes.balanceOf(DEAD), 1000e18);
    }

    function test_CapAndBalanceLimits() public {
        _configure();
        vm.deal(address(buyback), 12 ether);
        vm.startPrank(owner);
        vm.expectRevert(StakesBuyback.InvalidParam.selector);
        buyback.buybackAndBurn(6 ether, 0); // over the 5 ether cap
        buyback.buybackAndBurn(0, 0); // 0 = capped amount
        assertEq(address(buyback).balance, 7 ether);
        buyback.buybackAndBurn(0, 0);
        buyback.buybackAndBurn(0, 0); // last 2 ether
        assertEq(address(buyback).balance, 0);
        vm.expectRevert(StakesBuyback.NothingToDo.selector);
        buyback.buybackAndBurn(0, 0);
        vm.stopPrank();
    }

    function test_SlippageProtection() public {
        _configure();
        vm.deal(address(buyback), 1 ether);
        vm.prank(owner);
        vm.expectRevert(bytes("INSUFFICIENT_OUTPUT_AMOUNT"));
        buyback.buybackAndBurn(1 ether, 1001e18);
        assertEq(address(buyback).balance, 1 ether);
    }

    function test_NoWayToWithdrawHype() public {
        vm.deal(address(buyback), 1 ether);
        // the only payable exit is the router swap; rescueToken can't move HYPE or $STAKES
        _configure();
        vm.prank(owner);
        vm.expectRevert(StakesBuyback.InvalidParam.selector);
        buyback.rescueToken(stakes, owner);
    }

    function test_RescueOtherToken() public {
        _configure();
        MockToken other = new MockToken();
        other.mint(address(buyback), 7);
        vm.prank(owner);
        buyback.rescueToken(other, alice);
        assertEq(other.balanceOf(alice), 7);
    }

    function test_BurnHeld() public {
        _configure();
        stakes.mint(address(buyback), 42e18);
        vm.prank(carol);
        assertEq(buyback.burnHeld(), 42e18);
        assertEq(stakes.balanceOf(DEAD), 42e18);
        assertEq(buyback.totalBurned(), 42e18);
    }

    function test_LockConfig() public {
        vm.prank(owner);
        vm.expectRevert(StakesBuyback.NotConfigured.selector);
        buyback.lockConfig();
        _configure();
        vm.startPrank(owner);
        buyback.lockConfig();
        vm.expectRevert(StakesBuyback.Locked.selector);
        buyback.setToken(address(1));
        vm.expectRevert(StakesBuyback.Locked.selector);
        buyback.setRouter(address(1));
        vm.stopPrank();
    }

    function test_AdminIsOwnerOnly() public {
        vm.startPrank(alice);
        vm.expectRevert(abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, alice));
        buyback.setToken(address(stakes));
        vm.expectRevert(abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, alice));
        buyback.setRouter(address(router));
        vm.expectRevert(abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, alice));
        buyback.setOperator(alice);
        vm.expectRevert(abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, alice));
        buyback.setMaxPerBuyback(1);
        vm.stopPrank();
    }

    function testFuzz_BurnMatchesSpend(uint96 fund, uint64 rate) public {
        vm.assume(fund > 0 && rate > 0);
        _configure();
        router.setRate(rate);
        vm.deal(address(buyback), fund);
        vm.prank(owner);
        buyback.setMaxPerBuyback(type(uint256).max);
        vm.prank(owner);
        uint256 burned = buyback.buybackAndBurn(0, 0);
        assertEq(burned, (uint256(fund) * rate) / 1e18);
        assertEq(address(buyback).balance, 0);
    }
}
