/**
 * Payment provider interface — Razorpay-ready abstraction.
 * Controllers must not call provider SDKs directly.
 */
export class PaymentProvider {
  get name() {
    throw new Error("PaymentProvider.name not implemented")
  }

  async createOrder(_input) {
    throw new Error("createOrder not implemented")
  }

  async verifyPayment(_input) {
    throw new Error("verifyPayment not implemented")
  }

  async verifyWebhook(_input) {
    throw new Error("verifyWebhook not implemented")
  }

  async refundPayment(_input) {
    throw new Error("refundPayment not implemented")
  }

  async getPaymentStatus(_input) {
    throw new Error("getPaymentStatus not implemented")
  }
}
