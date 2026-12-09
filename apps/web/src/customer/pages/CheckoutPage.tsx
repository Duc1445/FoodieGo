import { useState, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Button, Card } from '@foodiego/ui';
import { ArrowLeft } from 'lucide-react';
import { toast } from 'sonner';
import { useCartStore } from '../../shared/stores/useCartStore';
import { CheckoutAPI } from '../../shared/services/checkout.api';
import { calculateDeliveryFee, calculateTotal, formatVnd, formatDong } from '../../shared/constants/pricing';

import { AddressSelector } from '../components/checkout/AddressSelector';
import { VoucherSelector } from '../components/VoucherSelector';
import { useAuthStore } from '../../shared/stores/useAuthStore';
import { AuthAPI } from '../../shared/services/auth.api';
import { getDeliveryQuote } from '../../shared/services/live.api';
import { LatLngPicker, type LatLngValue } from '../../shared/components/LatLngPicker';
import type { Coords } from '../components/checkout/AddressForm';
import type { ValidationResult } from '../../shared/services/promotion.api';

const PAYMENT_METHODS = {
  CASH: 'cash',
  CARD: 'card',
  WALLET: 'wallet',
} as const;

type PaymentMethodType = typeof PAYMENT_METHODS[keyof typeof PAYMENT_METHODS];

interface CheckoutFormData {
  addressId: string | null;
  deliveryAddress: string;
  phone: string;
  notes: string;
  paymentMethod: PaymentMethodType;
  coords?: Coords;
}

export function CheckoutPage() {
  const navigate = useNavigate();
  const { items, summary, version, actions, restaurant } = useCartStore();
  const { totalPrice: subtotal } = summary;
  const queryClient = useQueryClient();

  const [formData, setFormData] = useState<CheckoutFormData>({
    addressId: null,
    deliveryAddress: '',
    phone: '',
    notes: '',
    paymentMethod: PAYMENT_METHODS.CASH,
  });
  const [pickingOnMap, setPickingOnMap] = useState(false);
  const [appliedVoucher, setAppliedVoucher] = useState<ValidationResult | undefined>();
  const [error, setError] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Distance-based fee from the server; falls back to the flat fee until an address with coordinates is chosen.
  const hasCoords = !!formData.addressId && !!formData.coords;
  const { data: deliveryQuote } = useQuery({
    queryKey: ['delivery-quote', formData.addressId, formData.coords?.latitude, formData.coords?.longitude],
    queryFn: () => getDeliveryQuote(formData.addressId!),
    enabled: hasCoords,
    retry: false,
  });
  const deliveryFee = deliveryQuote?.deliveryFee ?? calculateDeliveryFee(subtotal);

  const saveCoords = async (v: LatLngValue) => {
    const { id: userId } = useAuthStore.getState().getUser('customer') || {};
    if (!userId || !formData.addressId) return;
    const coords = { latitude: v.lat, longitude: v.lng };
    try {
      await AuthAPI.updateAddress(userId, formData.addressId, coords);
      setFormData(prev => ({ ...prev, coords }));
      setPickingOnMap(false);
      queryClient.invalidateQueries({ queryKey: ['addresses'] });
    } catch {
      setError('Không lưu được vị trí, vui lòng thử lại.');
    }
  };

  // Calculate discount from applied voucher
  const discountAmount = appliedVoucher?.valid ? appliedVoucher.discountAmount || 0 : 0;
  const totalAfterDiscount = subtotal - discountAmount;
  const finalTotal = calculateTotal(totalAfterDiscount, deliveryFee);

  /**
   * Idempotency key: generated once on mount.
   * Reused on every retry (ref — no re-render).
   * Discarded automatically when component unmounts (navigate on success or user leaves).
   */
  const idempotencyKeyRef = useRef(crypto.randomUUID());

  /**
   * Checkout is only possible when:
   * - Cart has items
   * - version is known (received from backend — not null)
   * - Not currently submitting
   */
  const canCheckout = items.length > 0 && version !== null && !isSubmitting;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    if (!formData.deliveryAddress.trim()) {
      setError('Please enter a delivery address');
      return;
    }
    if (!formData.phone.trim()) {
      setError('Please enter a phone number');
      return;
    }
    if (!canCheckout) return;

    setIsSubmitting(true);
    try {
      let finalAddressId = formData.addressId;
      
      // If manual entry (no selected address ID), create the address first
      if (!finalAddressId) {
        const { id: userId } = useAuthStore.getState().getUser('customer') || {};
        if (userId) {
          const newAddress = await AuthAPI.addAddress(userId, {
            address: formData.deliveryAddress,
            phone: formData.phone,
            isDefault: false,
            ...(formData.coords ?? {}),
          });
          finalAddressId = newAddress.id;
        }
      }

      const result = await CheckoutAPI.checkout({
        cartVersion: version!,
        addressId: finalAddressId,
        paymentMethod: formData.paymentMethod,
        idempotencyKey: idempotencyKeyRef.current,
        voucherCode: appliedVoucher?.valid ? appliedVoucher.promotion?.code : undefined,
      });

      // Success — clear local cart then navigate. UUID is discarded with the component.
      await actions.clearCart();
      toast.success('Order successfully created!', {
        description: `Order ID: ${result.orderId}`,
        duration: 5000,
      });
      navigate(`/orders/success/${result.orderId}`);
    } catch (err: unknown) {
      const status = (err as { response?: { status?: number } })?.response?.status;
      const message = (err as { response?: { data?: { message?: string } } })?.response?.data?.message;

      if (status === 409) {
        // cartVersion mismatch — re-sync cart so version is fresh for retry
        setError('Your cart was updated. Please review and try again.');
        await actions.loadCart();
      } else if (status === 422) {
        setError(message || 'One or more items are no longer available.');
      } else if (status === 400) {
        setError(message || 'Invalid checkout request. Please try again.');
      } else {
        setError('Something went wrong. Please try again.');
      }
      // Idempotency key is retained — same key used on retry.
    } finally {
      setIsSubmitting(false);
    }
  };

  if (items.length === 0) {
    return (
      <div className="container mx-auto p-8 max-w-4xl">
        <Button variant="ghost" onClick={() => navigate('/cart')} className="mb-6">
          <ArrowLeft className="w-4 h-4 mr-2" /> Back
        </Button>
        <div className="text-center py-12">
          <p className="text-muted-foreground">No items in cart</p>
          <Button onClick={() => navigate('/')} className="mt-4">Go to Home</Button>
        </div>
      </div>
    );
  }

  return (
    <div className="container mx-auto p-8 max-w-4xl">
      <Button variant="ghost" onClick={() => navigate('/cart')} className="mb-6">
        <ArrowLeft className="w-4 h-4 mr-2" /> Back to Cart
      </Button>

      <h1 className="text-3xl font-bold mb-8">Checkout</h1>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-8">
        <div className="md:col-span-2 space-y-6">
          {error && (
            <div className="flex gap-3 p-4 rounded-lg bg-red-50 border border-red-200">
              <p className="text-sm text-red-700">{error}</p>
            </div>
          )}

          <Card className="p-6">
            <h3 className="font-bold text-lg mb-4">Delivery Information</h3>
            <form onSubmit={handleSubmit} className="space-y-4">
              <div className="mb-6">
                <AddressSelector 
                  selectedId={formData.addressId}
                  onSelect={(id) => setFormData(prev => ({ ...prev, addressId: id }))}
                  onAddressData={(address, phone, coords) => setFormData(prev => ({ ...prev, deliveryAddress: address, phone, coords }))}
                />
                {formData.addressId && !formData.coords && (
                  pickingOnMap ? (
                    <div className="mt-3"><LatLngPicker value={null} onChange={saveCoords} /></div>
                  ) : (
                    <Button type="button" variant="outline" className="mt-3" onClick={() => setPickingOnMap(true)}>
                      Chọn vị trí trên bản đồ
                    </Button>
                  )
                )}
              </div>

              <div>
                <label className="block text-sm font-medium mb-2">Delivery Notes</label>
                <textarea
                  placeholder="e.g., Leave at door, ring bell twice"
                  value={formData.notes}
                  onChange={(e) => setFormData(prev => ({ ...prev, notes: e.target.value }))}
                  className="w-full px-3 py-2 border border-input bg-background text-foreground rounded-lg resize-none focus:outline-none focus:ring-2 focus:ring-primary"
                  rows={3}
                />
              </div>

              <div>
                <label className="block text-sm font-medium mb-4">Payment Method</label>
                <div className="space-y-3">
                  {Object.values(PAYMENT_METHODS).map((method) => (
                    <label key={method} className="flex items-center gap-3 cursor-pointer">
                      <input
                        type="radio"
                        name="payment"
                        value={method}
                        checked={formData.paymentMethod === method}
                        onChange={() => setFormData(prev => ({ ...prev, paymentMethod: method as PaymentMethodType }))}
                        className="w-4 h-4 text-primary focus:ring-primary"
                      />
                      <span className="text-sm capitalize">
                        {method === PAYMENT_METHODS.CASH
                          ? 'Cash on Delivery'
                          : method === PAYMENT_METHODS.CARD
                          ? 'Credit/Debit Card'
                          : 'Digital Wallet'}
                      </span>
                    </label>
                  ))}
                </div>
              </div>

              <VoucherSelector
                orderValue={subtotal}
                restaurantId={restaurant.id}
                onVoucherApplied={setAppliedVoucher}
                appliedVoucher={appliedVoucher}
              />

              <Button
                type="submit"
                className="w-full mt-6 h-12 text-lg"
                disabled={!canCheckout}
              >
                {isSubmitting ? 'Placing Order...' : `Place Order - ${formatVnd(finalTotal)}`}
              </Button>

              {version === null && (
                <p className="text-xs text-center text-muted-foreground">
                  Syncing cart with server…
                </p>
              )}
            </form>
          </Card>
        </div>

        <div className="md:col-span-1">
          <Card className="p-6 sticky top-4">
            <h3 className="font-bold text-lg mb-6">Order Summary</h3>
            <div className="space-y-3 border-b pb-4 mb-4 max-h-[300px] overflow-y-auto">
              {items.map((item) => (
                <div key={item.id} className="flex justify-between text-sm">
                  <span className="line-clamp-1 pr-2">{item.quantity}x {item.name}</span>
                  <span className="flex-shrink-0">{formatVnd(Number(item.price) * item.quantity)}</span>
                </div>
              ))}
            </div>
            <div className="space-y-3 border-b pb-4 mb-4">
              <div className="flex justify-between text-sm">
                <span className="text-muted-foreground">Subtotal</span>
                <span>{formatVnd(subtotal)}</span>
              </div>
              {discountAmount > 0 && (
                <div className="flex justify-between text-sm text-green-600">
                  <span>Discount</span>
                  <span>-{formatVnd(discountAmount)}</span>
                </div>
              )}
              <div className="flex justify-between text-sm">
                <span className="text-muted-foreground">
                  Delivery{deliveryQuote ? ` (${(deliveryQuote.distanceM / 1000).toFixed(1).replace('.', ',')} km)` : ''}
                  {deliveryQuote && deliveryQuote.surgeMultiplier > 1 && (
                    <span data-testid="delivery-surge" className="ml-2 text-xs font-bold rounded bg-orange-100 text-orange-700 px-1.5 py-0.5">
                      ⚡×{String(deliveryQuote.surgeMultiplier).replace('.', ',')}
                    </span>
                  )}
                </span>
                <span data-testid="delivery-fee">{deliveryQuote ? formatDong(deliveryFee) : formatVnd(deliveryFee)}</span>
              </div>
            </div>
            <div className="flex justify-between font-bold text-lg">
              <span>Total</span>
              <span className="text-primary">{formatVnd(finalTotal)}</span>
            </div>
          </Card>
        </div>
      </div>
    </div>
  );
}
