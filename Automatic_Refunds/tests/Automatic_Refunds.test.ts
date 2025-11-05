import { describe, it, expect, beforeEach } from 'vitest';
import { Cl } from '@stacks/transactions';

// Mock Clarinet test environment
const accounts = {
  deployer: 'ST1PQHQKV0RJXZFY1DGX8MNSNYVE3VGZJSRTPGZGM',
  wallet_1: 'ST1SJ3DTE5DN7X54YDH5D64R3BCB6A2AG2ZQ8YPD5',
  wallet_2: 'ST2CY5V39NHDPWSXMW9QDT3HC3GD6Q6XX4CFRK9AG',
};

describe('Automatic Refunds Contract', () => {
  const contractName = 'automatic-refunds';

  describe('Timestamp Management', () => {
    it('should allow owner to update timestamp', () => {
      const newTimestamp = 1000000;
      const result = simnet.callPublicFn(
        contractName,
        'update-timestamp',
        [Cl.uint(newTimestamp)],
        accounts.deployer
      );
      
      expect(result.result).toBe(Cl.ok(Cl.bool(true)));
    });

    it('should reject timestamp update from non-owner', () => {
      const result = simnet.callPublicFn(
        contractName,
        'update-timestamp',
        [Cl.uint(1000000)],
        accounts.wallet_1
      );
      
      expect(result.result).toBe(Cl.error(Cl.uint(100))); // err-owner-only
    });

    it('should reject backwards timestamp', () => {
      simnet.callPublicFn(
        contractName,
        'update-timestamp',
        [Cl.uint(1000000)],
        accounts.deployer
      );

      const result = simnet.callPublicFn(
        contractName,
        'update-timestamp',
        [Cl.uint(500000)],
        accounts.deployer
      );
      
      expect(result.result).toBe(Cl.error(Cl.uint(107))); // err-invalid-timestamp
    });
  });

  describe('Purchase Creation', () => {
    beforeEach(() => {
      // Set initial timestamp
      simnet.callPublicFn(
        contractName,
        'update-timestamp',
        [Cl.uint(1000000)],
        accounts.deployer
      );
    });

    it('should create a purchase successfully', () => {
      const result = simnet.callPublicFn(
        contractName,
        'create-purchase',
        [Cl.uint(1000), Cl.stringAscii('Test purchase')],
        accounts.wallet_1
      );
      
      expect(result.result).toBe(Cl.ok(Cl.uint(1)));
    });

    it('should reject zero amount purchase', () => {
      const result = simnet.callPublicFn(
        contractName,
        'create-purchase',
        [Cl.uint(0), Cl.stringAscii('Invalid purchase')],
        accounts.wallet_1
      );
      
      expect(result.result).toBe(Cl.error(Cl.uint(106))); // err-invalid-amount
    });

    it('should increment purchase IDs correctly', () => {
      const result1 = simnet.callPublicFn(
        contractName,
        'create-purchase',
        [Cl.uint(1000), Cl.stringAscii('First')],
        accounts.wallet_1
      );
      
      const result2 = simnet.callPublicFn(
        contractName,
        'create-purchase',
        [Cl.uint(2000), Cl.stringAscii('Second')],
        accounts.wallet_1
      );
      
      expect(result1.result).toBe(Cl.ok(Cl.uint(1)));
      expect(result2.result).toBe(Cl.ok(Cl.uint(2)));
    });

    it('should maintain separate counters per buyer', () => {
      const result1 = simnet.callPublicFn(
        contractName,
        'create-purchase',
        [Cl.uint(1000), Cl.stringAscii('Buyer 1')],
        accounts.wallet_1
      );
      
      const result2 = simnet.callPublicFn(
        contractName,
        'create-purchase',
        [Cl.uint(2000), Cl.stringAscii('Buyer 2')],
        accounts.wallet_2
      );
      
      expect(result1.result).toBe(Cl.ok(Cl.uint(1)));
      expect(result2.result).toBe(Cl.ok(Cl.uint(1)));
    });
  });

  describe('Refund Requests', () => {
    beforeEach(() => {
      // Setup: Set timestamp and create purchase
      simnet.callPublicFn(
        contractName,
        'update-timestamp',
        [Cl.uint(1000000)],
        accounts.deployer
      );
      
      simnet.callPublicFn(
        contractName,
        'create-purchase',
        [Cl.uint(5000), Cl.stringAscii('Test purchase')],
        accounts.wallet_1
      );
      
      // Fund the contract
      simnet.callPublicFn(
        contractName,
        'deposit-funds',
        [Cl.uint(10000)],
        accounts.deployer
      );
    });

    it('should process refund within window', () => {
      // Advance time by 12 hours (43200 seconds)
      simnet.callPublicFn(
        contractName,
        'update-timestamp',
        [Cl.uint(1043200)],
        accounts.deployer
      );

      const result = simnet.callPublicFn(
        contractName,
        'request-refund',
        [Cl.uint(1)],
        accounts.wallet_1
      );
      
      expect(result.result).toBe(Cl.ok(Cl.bool(true)));
    });

    it('should reject refund outside window', () => {
      // Advance time beyond 24 hours (86400 seconds)
      simnet.callPublicFn(
        contractName,
        'update-timestamp',
        [Cl.uint(1090000)],
        accounts.deployer
      );

      const result = simnet.callPublicFn(
        contractName,
        'request-refund',
        [Cl.uint(1)],
        accounts.wallet_1
      );
      
      expect(result.result).toBe(Cl.error(Cl.uint(103))); // err-not-eligible
    });

    it('should reject double refund', () => {
      simnet.callPublicFn(
        contractName,
        'update-timestamp',
        [Cl.uint(1043200)],
        accounts.deployer
      );

      simnet.callPublicFn(
        contractName,
        'request-refund',
        [Cl.uint(1)],
        accounts.wallet_1
      );

      const result = simnet.callPublicFn(
        contractName,
        'request-refund',
        [Cl.uint(1)],
        accounts.wallet_1
      );
      
      expect(result.result).toBe(Cl.error(Cl.uint(102))); // err-already-refunded
    });

    it('should reject refund for non-existent purchase', () => {
      const result = simnet.callPublicFn(
        contractName,
        'request-refund',
        [Cl.uint(999)],
        accounts.wallet_1
      );
      
      expect(result.result).toBe(Cl.error(Cl.uint(101))); // err-not-found
    });

    it('should reject refund with insufficient contract balance', () => {
      // Create purchase larger than contract balance
      simnet.callPublicFn(
        contractName,
        'create-purchase',
        [Cl.uint(50000), Cl.stringAscii('Large purchase')],
        accounts.wallet_2
      );

      const result = simnet.callPublicFn(
        contractName,
        'request-refund',
        [Cl.uint(1)],
        accounts.wallet_2
      );
      
      expect(result.result).toBe(Cl.error(Cl.uint(104))); // err-insufficient-balance
    });
  });

  describe('Read-Only Functions', () => {
    beforeEach(() => {
      simnet.callPublicFn(
        contractName,
        'update-timestamp',
        [Cl.uint(1000000)],
        accounts.deployer
      );
      
      simnet.callPublicFn(
        contractName,
        'create-purchase',
        [Cl.uint(3000), Cl.stringAscii('Test')],
        accounts.wallet_1
      );
    });

    it('should check refund eligibility correctly', () => {
      const result = simnet.callReadOnlyFn(
        contractName,
        'is-refund-eligible',
        [Cl.principal(accounts.wallet_1), Cl.uint(1)],
        accounts.wallet_1
      );
      
      expect(result.result).toBe(Cl.ok(Cl.bool(true)));
    });

    it('should get purchase details', () => {
      const result = simnet.callReadOnlyFn(
        contractName,
        'get-purchase',
        [Cl.principal(accounts.wallet_1), Cl.uint(1)],
        accounts.wallet_1
      );
      
      expect(result.result).toBeTruthy();
    });

    it('should calculate time remaining correctly', () => {
      // Advance time by 10 hours
      simnet.callPublicFn(
        contractName,
        'update-timestamp',
        [Cl.uint(1036000)],
        accounts.deployer
      );

      const result = simnet.callReadOnlyFn(
        contractName,
        'get-time-remaining',
        [Cl.principal(accounts.wallet_1), Cl.uint(1)],
        accounts.wallet_1
      );
      
      expect(result.result).toBe(Cl.ok(Cl.uint(50400))); // 14 hours remaining
    });

    it('should return zero time remaining after window', () => {
      simnet.callPublicFn(
        contractName,
        'update-timestamp',
        [Cl.uint(1090000)],
        accounts.deployer
      );

      const result = simnet.callReadOnlyFn(
        contractName,
        'get-time-remaining',
        [Cl.principal(accounts.wallet_1), Cl.uint(1)],
        accounts.wallet_1
      );
      
      expect(result.result).toBe(Cl.ok(Cl.uint(0)));
    });
  });

  describe('Admin Functions', () => {
    it('should allow owner to set refund window', () => {
      const result = simnet.callPublicFn(
        contractName,
        'set-refund-window',
        [Cl.uint(172800)], // 48 hours
        accounts.deployer
      );
      
      expect(result.result).toBe(Cl.ok(Cl.bool(true)));
    });

    it('should reject non-owner setting refund window', () => {
      const result = simnet.callPublicFn(
        contractName,
        'set-refund-window',
        [Cl.uint(172800)],
        accounts.wallet_1
      );
      
      expect(result.result).toBe(Cl.error(Cl.uint(100))); // err-owner-only
    });

    it('should allow owner emergency withdraw', () => {
      simnet.callPublicFn(
        contractName,
        'deposit-funds',
        [Cl.uint(10000)],
        accounts.deployer
      );

      const result = simnet.callPublicFn(
        contractName,
        'emergency-withdraw',
        [Cl.uint(5000)],
        accounts.deployer
      );
      
      expect(result.result).toBeTruthy();
    });

    it('should reject non-owner emergency withdraw', () => {
      const result = simnet.callPublicFn(
        contractName,
        'emergency-withdraw',
        [Cl.uint(5000)],
        accounts.wallet_1
      );
      
      expect(result.result).toBe(Cl.error(Cl.uint(100))); // err-owner-only
    });

    it('should get contract balance', () => {
      const result = simnet.callReadOnlyFn(
        contractName,
        'get-contract-balance',
        [],
        accounts.deployer
      );
      
      expect(result.result).toBeTruthy();
    });

    it('should get refund window setting', () => {
      const result = simnet.callReadOnlyFn(
        contractName,
        'get-refund-window',
        [],
        accounts.wallet_1
      );
      
      expect(result.result).toBe(Cl.ok(Cl.uint(86400)));
    });
  });

  describe('Fund Deposits', () => {
    it('should accept fund deposits', () => {
      const result = simnet.callPublicFn(
        contractName,
        'deposit-funds',
        [Cl.uint(5000)],
        accounts.wallet_1
      );
      
      expect(result.result).toBeTruthy();
    });

    it('should reject zero amount deposits', () => {
      const result = simnet.callPublicFn(
        contractName,
        'deposit-funds',
        [Cl.uint(0)],
        accounts.wallet_1
      );
      
      expect(result.result).toBe(Cl.error(Cl.uint(106))); // err-invalid-amount
    });
  });
});