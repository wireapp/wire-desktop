/*
 * Wire
 * Copyright (C) 2018 Wire Swiss GmbH
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU General Public License as published by
 * the Free Software Foundation, either version 3 of the License, or
 * (at your option) any later version.
 *
 * This program is distributed in the hope that it will be useful,
 * but WITHOUT ANY WARRANTY; without even the implied warranty of
 * MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the
 * GNU General Public License for more details.
 *
 * You should have received a copy of the GNU General Public License
 * along with this program. If not, see http://www.gnu.org/licenses/.
 *
 */

import {ACCOUNT_ACTION, addAccount, deleteAccount, updateAccount, updateAccountBadge, updateAccountData} from '../';
import {generateUUID} from '../../lib/util';
import {switchAccount} from '../AccountAction';

describe('action creators', () => {
  describe('addAccount', () => {
    it('should create action to add account with session', () => {
      const action = addAccount();
      expect(action.type).toEqual(ACCOUNT_ACTION.ADD_ACCOUNT);
      expect(action.sessionID).toEqual(expect.any(String));
    });
  });

  describe('updateAccount', () => {
    it('should create action to update account', () => {
      const id = generateUUID();
      const data = {name: 'Foo'};
      const action = {
        data,
        id,
        type: ACCOUNT_ACTION.UPDATE_ACCOUNT,
      };
      expect(updateAccount(id, data)).toEqual(action);
    });

    it('validates and dispatches a partial account update', () => {
      const accountId = generateUUID();
      const accountData = {
        badgeCount: 2,
        name: 'Updated account',
      };
      const dispatch = jest.fn();

      updateAccountData(accountId, accountData)(dispatch);

      expect(dispatch).toHaveBeenCalledWith({
        data: accountData,
        id: accountId,
        type: ACCOUNT_ACTION.UPDATE_ACCOUNT,
      });
    });

    it('rejects an empty WebApp URL update before dispatch', () => {
      const accountId = generateUUID();
      const dispatch = jest.fn();
      const warningSpy = jest.spyOn(console, 'warn').mockImplementation();

      try {
        updateAccountData(accountId, {webappUrl: ''})(dispatch);

        expect(dispatch).not.toHaveBeenCalled();
        expect(warningSpy).toHaveBeenCalledTimes(1);
      } finally {
        warningSpy.mockRestore();
      }
    });
  });

  describe('switchAccount', () => {
    it('should create action to switch account', () => {
      const id = generateUUID();
      const action = {
        id,
        type: ACCOUNT_ACTION.SWITCH_ACCOUNT,
      };
      expect(switchAccount(id)).toEqual(action);
    });
  });

  describe('updateAccountBadge', () => {
    it('should create action to update account badge', () => {
      const id = generateUUID();
      const count = 42;
      const action = {
        count,
        id,
        type: ACCOUNT_ACTION.UPDATE_ACCOUNT_BADGE,
      };
      expect(updateAccountBadge(id, count)).toEqual(action);
    });
  });

  describe('deleteAccount', () => {
    it('should create action to delete an account', () => {
      const id = generateUUID();
      const action = {
        id,
        type: ACCOUNT_ACTION.DELETE_ACCOUNT,
      };
      expect(deleteAccount(id)).toEqual(action);
    });
  });
});
