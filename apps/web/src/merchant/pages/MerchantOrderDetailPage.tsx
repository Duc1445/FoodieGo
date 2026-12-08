import { useQuery } from '@tanstack/react-query';
import { useParams, useNavigate } from 'react-router-dom';
import { OrderAPI } from '../../shared/services/order.api';
import { Card, CardHeader, CardTitle, CardContent, Badge, Skeleton, Button } from '@foodiego/ui';
import { ArrowLeft, RefreshCw, AlertCircle, MapPin, Phone, Clock, User } from 'lucide-react';
import { MerchantAccept } from '../components/MerchantAccept';
import { EmptyState } from '../../shared/components/EmptyState';
import { getStatusColor } from '../../shared/order-status';
import { OrderTimeline } from '../../customer/components/OrderTimeline';
import { OrderChat } from '../../shared/components/OrderChat';

export function MerchantOrderDetailPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();

  const {
    data: order,
    isLoading: isLoadingOrder,
    isError: isOrderError,
    error,
    refetch,
    isRefetching
  } = useQuery({
    queryKey: ['merchant-order', id],
    queryFn: () => OrderAPI.getOrderDetail(id!),
    enabled: !!id,
    retry: false,
    refetchInterval: 5000,
  });

  const isLoading = isLoadingOrder;

  // Handle errors
  if (isOrderError) {
    const isUnauthorized = (error as any)?.response?.status === 401 || (error as any)?.response?.status === 403;
    const isNotFound = (error as any)?.response?.status === 404;

    return (
      <div className="container mx-auto p-4 max-w-4xl space-y-4">
        <Button variant="ghost" onClick={() => navigate('/merchant/orders')} className="mb-4">
          <ArrowLeft className="w-4 h-4 mr-2" /> Back to Orders
        </Button>
        <EmptyState 
          icon={AlertCircle}
          title={isUnauthorized ? "Unauthorized" : isNotFound ? "Order Not Found" : "Failed to load order"}
          description={isUnauthorized ? "You don't have permission to view this order." : isNotFound ? "The order you're looking for doesn't exist." : "Something went wrong while fetching order details."}
          actionLabel="Try Again"
          onAction={() => refetch()}
        />
      </div>
    );
  }

  // Handle loading
  if (isLoading || !order) {
    return (
      <div className="container mx-auto p-4 max-w-4xl space-y-6">
        <div className="flex items-center space-x-4 mb-6">
          <Skeleton className="w-24 h-10" />
          <Skeleton className="w-48 h-8" />
        </div>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          <div className="md:col-span-2 space-y-6">
            <Card>
              <CardHeader><Skeleton className="h-6 w-1/3" /></CardHeader>
              <CardContent className="space-y-4">
                {[1, 2].map(i => <Skeleton key={i} className="h-12 w-full" />)}
              </CardContent>
            </Card>
          </div>
        </div>
      </div>
    );
  }


  return (
    <div className="container mx-auto p-4 max-w-5xl space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between mb-6 gap-4">
        <div className="flex items-center space-x-4">
          <Button variant="outline" size="sm" onClick={() => navigate('/merchant/orders')}>
            <ArrowLeft className="w-4 h-4 mr-2" /> Orders
          </Button>
          <h1 className="text-2xl font-bold">Order #{order.id.slice(0, 8)}</h1>
          <Badge data-testid="order-status-badge" data-status={order.status} className={`${getStatusColor(order.status)} text-white capitalize`}>
            {order.status}
          </Badge>
        </div>
        <div className="flex items-center gap-2">
        <MerchantAccept orderId={order.id} status={order.status} merchantAcceptedAt={order.merchantAcceptedAt} paymentStatus={order.paymentStatus} />
        <Button variant="secondary" size="sm" onClick={() => refetch()} disabled={isRefetching}>
          <RefreshCw className={`w-4 h-4 mr-2 ${isRefetching ? 'animate-spin' : ''}`} />
          Refresh
        </Button>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        <div className="md:col-span-2 space-y-6">
          {/* Customer Information */}
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <User className="w-5 h-5" />
                Customer Information
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="flex items-center gap-2">
                <User className="w-4 h-4 text-muted-foreground" />
                <span className="font-medium">{order.customerName || 'Unknown'}</span>
              </div>
              {order.customerPhone && (
                <div className="flex items-center gap-2">
                  <Phone className="w-4 h-4 text-muted-foreground" />
                  <a href={`tel:${order.customerPhone}`} className="text-blue-600 hover:underline">
                    {order.customerPhone}
                  </a>
                </div>
              )}
              {order.deliveryAddress && (
                <div className="flex items-start gap-2">
                  <MapPin className="w-4 h-4 text-muted-foreground mt-1" />
                  <span className="text-sm">{order.deliveryAddress}</span>
                </div>
              )}
            </CardContent>
          </Card>

          {/* Order Items Section */}
          <Card>
            <CardHeader>
              <CardTitle>Order Items</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              {order.items.map((item) => (
                <div key={item.id} className="flex justify-between items-center py-2 border-b last:border-0 border-border">
                  <div className="flex items-center space-x-3">
                    <div className="font-medium">{item.itemName}</div>
                    <span className="text-sm text-muted-foreground">x{item.quantity}</span>
                  </div>
                  <div className="font-semibold text-right">
                    ${((item.itemPrice * item.quantity) / 100).toFixed(2)}
                  </div>
                </div>
              ))}
            </CardContent>
          </Card>

          {/* Price Summary */}
          <Card>
            <CardHeader>
              <CardTitle>Payment Summary</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2 text-sm">
              <div className="flex justify-between">
                <span className="text-muted-foreground">Subtotal</span>
                <span>${(order.subtotal / 100).toFixed(2)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">Delivery Fee</span>
                <span>${(order.deliveryFee / 100).toFixed(2)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">Tax</span>
                <span>${(order.tax / 100).toFixed(2)}</span>
              </div>
              {order.discount > 0 && (
                <div className="flex justify-between text-green-600">
                  <span>Discount</span>
                  <span>-${(order.discount / 100).toFixed(2)}</span>
                </div>
              )}
              <div className="pt-4 mt-2 border-t border-border flex justify-between font-bold text-lg">
                <span>Total</span>
                <span>${(order.total / 100).toFixed(2)}</span>
              </div>
            </CardContent>
          </Card>
        </div>

        {/* Order Timeline */}
        <div className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Clock className="w-5 h-5" />
                Order Timeline
              </CardTitle>
            </CardHeader>
            <CardContent>
              <OrderTimeline currentStatus={order.status} />
            </CardContent>
          </Card>
          <OrderChat orderId={order.id} />
        </div>
      </div>
    </div>
  );
}
