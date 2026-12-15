/**
 * @file wallet.controller.js
 * @description HTTP responses for the Zaykaa Credits balance and ledger.
 */
import defaultWalletService from './wallet.service.js';

export class WalletController {
  /**
   * @param {import('./wallet.service.js').WalletService} [service]
   */
  constructor(service = defaultWalletService) {
    this.service = service;
  }

  /**
   * GET /api/wallet
   */
  getWallet = async (req, res, next) => {
    try {
      const wallet = await this.service.getWallet(req.user?.id, {
        limit: req.query?.limit,
      });
      return res.status(200).json({
        success: true,
        data: wallet,
        message: 'Wallet retrieved successfully',
      });
    } catch (err) {
      return next(err);
    }
  };
}

const defaultWalletController = new WalletController();
export const getWallet = defaultWalletController.getWallet;
export default defaultWalletController;

// Controller: Returns the signed-in customer's credit balance and history.
