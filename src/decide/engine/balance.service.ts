import { Injectable } from '@nestjs/common';
import { NightState } from './state.service';

@Injectable()
export class BalanceService {
  available(state: NightState, accountId: string): number { return state.accounts.get(accountId)?.balance ?? 0; }
  credit(state: NightState, accountId: string, amount: number): void {
    const account = state.accounts.get(accountId);
    if (account) account.balance += amount;
  }
  debitOrReserve(state: NightState, accountId: string, amount: number): void {
    const account = state.accounts.get(accountId);
    if (account) account.balance -= amount;
  }
  release(state: NightState, accountId: string, amount: number): void { this.credit(state, accountId, amount); }
}
