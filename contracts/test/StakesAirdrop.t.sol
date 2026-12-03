// SPDX-License-Identifier: MIT
pragma solidity 0.8.34;

import {Test} from "forge-std/Test.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {StakesAirdrop} from "../contracts/StakesAirdrop.sol";
import {MockToken} from "../contracts/mocks/MockV2Router.sol";

contract StakesAirdropTest is Test {
    StakesAirdrop internal drop;
    MockToken internal stakes;
    address internal owner = makeAddr("owner");
    address internal alice = makeAddr("alice");
    address internal bob = makeAddr("bob");
    address internal carol = makeAddr("carol");
    address internal dave = makeAddr("dave");

    address[4] internal who;
    uint256[4] internal amt = [uint256(100e18), 250e18, 50e18, 600e18];
    bytes32[4] internal leaves;
    bytes32 internal h01;
    bytes32 internal h23;
    bytes32 internal root;
    uint256 internal constant TOTAL = 1000e18;

    function setUp() public {
        drop = new StakesAirdrop(owner);
        stakes = new MockToken();
        who = [alice, bob, carol, dave];
        for (uint256 i = 0; i < 4; i++) leaves[i] = _leaf(i, who[i], amt[i]);
        h01 = _hashPair(leaves[0], leaves[1]);
        h23 = _hashPair(leaves[2], leaves[3]);
        root = _hashPair(h01, h23);
        stakes.mint(owner, 10_000e18);
    }

    function _leaf(uint256 i, address a, uint256 v) internal pure returns (bytes32) {
        return keccak256(bytes.concat(keccak256(abi.encode(i, a, v))));
    }

    function _hashPair(bytes32 a, bytes32 b) internal pure returns (bytes32) {
        return a < b ? keccak256(abi.encode(a, b)) : keccak256(abi.encode(b, a));
    }

    function _proof(uint256 i) internal view returns (bytes32[] memory p) {
        p = new bytes32[](2);
        p[0] = leaves[i ^ 1];
        p[1] = i < 2 ? h23 : h01;
    }

    function _create(bytes32 r, uint256 total, uint64 deadline) internal returns (uint256 id) {
        vm.startPrank(owner);
        stakes.approve(address(drop), total);
        id = drop.createCampaign(r, total, deadline, "https://www.elystakes.lol/airdrop/0.json");
        vm.stopPrank();
    }

    function _setToken() internal {
        vm.prank(owner);
        drop.setToken(address(stakes));
    }

    function test_EveryoneClaimsExactlyTheirAmount() public {
        _setToken();
        uint256 id = _create(root, TOTAL, uint64(block.timestamp + 30 days));
        assertEq(stakes.balanceOf(address(drop)), TOTAL);
        for (uint256 i = 0; i < 4; i++) {
            // anyone can submit; tokens always go to the listed account
            vm.prank(makeAddr("relayer"));
            drop.claim(id, i, who[i], amt[i], _proof(i));
            assertEq(stakes.balanceOf(who[i]), amt[i]);
            assertTrue(drop.isClaimed(id, i));
        }
        assertEq(stakes.balanceOf(address(drop)), 0);
        assertEq(drop.campaign(id).claimed, TOTAL);
    }

    function test_CannotClaimTwice() public {
        _setToken();
        uint256 id = _create(root, TOTAL, uint64(block.timestamp + 1 days));
        drop.claim(id, 1, bob, amt[1], _proof(1));
        vm.expectRevert(StakesAirdrop.AlreadyClaimed.selector);
        drop.claim(id, 1, bob, amt[1], _proof(1));
    }

    function test_WrongAmountAccountOrProofRejected() public {
        _setToken();
        uint256 id = _create(root, TOTAL, uint64(block.timestamp + 1 days));
        vm.expectRevert(StakesAirdrop.InvalidProof.selector);
        drop.claim(id, 0, alice, amt[0] + 1, _proof(0));
        vm.expectRevert(StakesAirdrop.InvalidProof.selector);
        drop.claim(id, 0, bob, amt[0], _proof(0)); // someone else's slot
        vm.expectRevert(StakesAirdrop.InvalidProof.selector);
        drop.claim(id, 0, alice, amt[0], _proof(2));
    }

    function test_DeadlineAndSweep() public {
        _setToken();
        uint64 deadline = uint64(block.timestamp + 7 days);
        uint256 id = _create(root, TOTAL, deadline);
        drop.claim(id, 3, dave, amt[3], _proof(3));

        vm.prank(owner);
        vm.expectRevert(StakesAirdrop.CampaignActive.selector);
        drop.sweep(id, owner);

        vm.warp(deadline + 1);
        vm.expectRevert(StakesAirdrop.CampaignEnded.selector);
        drop.claim(id, 0, alice, amt[0], _proof(0));

        address treasury = makeAddr("treasury");
        vm.prank(owner);
        drop.sweep(id, treasury);
        assertEq(stakes.balanceOf(treasury), TOTAL - amt[3]);
        vm.prank(owner);
        vm.expectRevert(StakesAirdrop.AlreadySwept.selector);
        drop.sweep(id, treasury);
    }

    function test_CampaignsAreIsolated() public {
        _setToken();
        uint256 a = _create(root, TOTAL, uint64(block.timestamp + 1 days));
        uint256 b = _create(root, TOTAL, uint64(block.timestamp + 30 days));
        drop.claim(a, 0, alice, amt[0], _proof(0));
        drop.claim(b, 0, alice, amt[0], _proof(0)); // same list, separate campaign
        assertEq(stakes.balanceOf(alice), 2 * amt[0]);

        vm.warp(block.timestamp + 2 days);
        vm.prank(owner);
        drop.sweep(a, owner);
        // b is untouched and still fully payable
        for (uint256 i = 1; i < 4; i++) drop.claim(b, i, who[i], amt[i], _proof(i));
        assertEq(stakes.balanceOf(address(drop)), 0);
    }

    function test_UnderfundedListCannotDrainOtherCampaigns() public {
        _setToken();
        uint256 good = _create(root, TOTAL, uint64(block.timestamp + 30 days));
        uint256 bad = _create(root, 200e18, uint64(block.timestamp + 30 days)); // wrong total
        drop.claim(bad, 0, alice, amt[0], _proof(0)); // 100 of 200
        vm.expectRevert(StakesAirdrop.ExceedsCampaign.selector);
        drop.claim(bad, 1, bob, amt[1], _proof(1)); // 250 would exceed 200
        // the good campaign still pays everyone in full
        for (uint256 i = 0; i < 4; i++) drop.claim(good, i, who[i], amt[i], _proof(i));
    }

    function test_TokenSetOnceAndRequired() public {
        vm.prank(owner);
        vm.expectRevert(StakesAirdrop.TokenNotSet.selector);
        drop.createCampaign(root, TOTAL, uint64(block.timestamp + 1), "");
        _setToken();
        vm.prank(owner);
        vm.expectRevert(StakesAirdrop.TokenAlreadySet.selector);
        drop.setToken(address(1));
    }

    function test_BadCampaignParams() public {
        _setToken();
        vm.startPrank(owner);
        vm.expectRevert(StakesAirdrop.InvalidParam.selector);
        drop.createCampaign(bytes32(0), TOTAL, uint64(block.timestamp + 1), "");
        vm.expectRevert(StakesAirdrop.InvalidParam.selector);
        drop.createCampaign(root, 0, uint64(block.timestamp + 1), "");
        vm.expectRevert(StakesAirdrop.InvalidParam.selector);
        drop.createCampaign(root, TOTAL, uint64(block.timestamp), "");
        vm.stopPrank();
        vm.expectRevert(StakesAirdrop.UnknownCampaign.selector);
        drop.claim(9, 0, alice, 1, new bytes32[](0));
    }

    function test_AdminIsOwnerOnly() public {
        vm.startPrank(alice);
        vm.expectRevert(abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, alice));
        drop.setToken(address(stakes));
        vm.expectRevert(abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, alice));
        drop.createCampaign(root, TOTAL, uint64(block.timestamp + 1), "");
        vm.expectRevert(abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, alice));
        drop.sweep(0, alice);
        vm.stopPrank();
    }

    function testFuzz_ClaimedBitsIndependent(uint16 a, uint16 b) public {
        vm.assume(a != b);
        _setToken();
        // single-leaf tree: root == leaf, empty proof
        bytes32 r = _leaf(a, alice, 1e18);
        uint256 id = _create(r, 1e18, uint64(block.timestamp + 1 days));
        drop.claim(id, a, alice, 1e18, new bytes32[](0));
        assertTrue(drop.isClaimed(id, a));
        assertFalse(drop.isClaimed(id, b));
    }
}
