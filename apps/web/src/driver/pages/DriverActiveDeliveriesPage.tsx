import { Card, CardContent, Badge, Button, Skeleton } from '@foodiego/ui';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { DeliveryAPI, DRIVER_DELIVERIES_QUERY_KEY } from '../../shared/services/delivery.api';
import { OrderAPI } from '../../shared/services/order.api';
import { useAuthStore } from '../../shared/stores/useAuthStore';
import { toast } from 'sonner';
import { CheckCircle, Truck, Package, ArrowRight } from 'lucide-react';
import { useState } from 'react';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@foodiego/ui';
import { EmptyState } from '../../shared/components/EmptyState';
import { Link } from 'react-router-dom';

export function DriverActiveDeliveriesPage() {
  const queryClient = useQueryClient();
  const user = useAuthStore((state) => state.getUser('driver'));
  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(null);

  const { data: activeDeliveries, isLoading } = useQuery({
    queryKey: [...DRIVER_DELIVERIES_QUERY_KEY, 'active', user?.id],
    queryFn: () => DeliveryAPI.listDeliveries({ driverId: user?.id, limit: 50, sort: '-created_at' }),
    refetchInterval: 15000,
    enabled: !!user?.id,
  });

  // Filter only active ones (accepted or delivering)
  const currentActive = activeDeliveries?.filter(d => ['accepted', 'picked_up', 'delivering'].includes(d.status)) || [];

  const updateStatusMutation = useMutation({
    mutationFn: ({ deliveryId, status }: { deliveryId: string; status: 'picked_up' | 'delivered' }) =>
      DeliveryAPI.updateDeliveryStatus(deliveryId, status),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: DRIVER_DELIVERIES_QUERY_KEY });
      toast.success('Delivery status updated');
    },
    onError: (err: any) => {
      toast.error(err.response?.data?.message || 'Failed to update status');
    },
  });

  return (
    <div className="max-w-4xl mx-auto space-y-6">
      <div className="flex items-center gap-3 mb-6">
        <Truck className="w-8 h-8 text-primary" />
        <div>
          <h1 className="text-2xl font-bold text-foreground">Active Deliveries</h1>
          <p className="text-foreground/70">Manage your current orders</p>
        </div>
      </div>

      <div className="space-y-4">
        {isLoading ? (
          <Skeleton className="h-32 w-full rounded-lg" />
        ) : currentActive.length === 0 ? (
          <div className="bg-card border rounded-lg">
            <EmptyState
              icon={Package}
              title="No active deliveries"
              description="You do not have any active deliveries. Go to Available Orders to accept one."
              actionLabel="View Available Orders"
              onAction={() => window.location.href = '/driver/available'}
            />
          </div>
        ) : (
          currentActive.map((delivery) => {
            const canStartDelivery = delivery.status === 'accepted';
            const canComplete = delivery.status === 'picked_up' || delivery.status === 'delivering';

            return (
              <Card key={delivery.id}>
                <CardContent className="p-6">
                  <div className="flex justify-between items-start">
                    <div className="space-y-2 cursor-pointer" onClick={() => setSelectedOrderId(delivery.orderId)}>
                      <div className="flex items-center gap-3">
                        <span className="font-semibold text-lg hover:underline text-primary">Order #{delivery.orderId.slice(0, 8)}</span>
                        <Badge variant={delivery.status === 'accepted' ? 'secondary' : 'default'}>
                          {delivery.status === 'accepted' ? 'Assigned' : delivery.status === 'picked_up' || delivery.status === 'delivering' ? 'Picked Up' : delivery.status}
                        </Badge>
                      </div>
                      <p className="text-sm text-muted-foreground">
                        Accepted at: {new Date(delivery.createdAt).toLocaleTimeString()}
                      </p>
                      {delivery.restaurantName && (
                        <div className="text-xs space-y-0.5 mt-1">
                          <p className="text-muted-foreground"><span className="font-semibold text-foreground">Pickup:</span> {delivery.restaurantName}</p>
                          {delivery.restaurantAddress && <p className="text-muted-foreground">{delivery.restaurantAddress}</p>}
                          {delivery.restaurantPhone && <p className="text-muted-foreground">📞 {delivery.restaurantPhone}</p>}
                        </div>
                      )}
                      {delivery.customerName && (
                        <div className="text-xs space-y-0.5 mt-1">
                          <p className="text-muted-foreground"><span className="font-semibold text-foreground">Deliver to:</span> {delivery.customerName}</p>
                          {delivery.customerAddress && <p className="text-muted-foreground">{delivery.customerAddress}</p>}
                          {delivery.customerPhone && <p className="text-muted-foreground">📞 {delivery.customerPhone}</p>}
                        </div>
                      )}
                    </div>

                    <div className="flex gap-2">
                      <Link to={`/driver/orders/${delivery.orderId}`}>
                        <Button variant="outline" size="sm">
                          <ArrowRight className="w-4 h-4 mr-2" />
                          Details
                        </Button>
                      </Link>
                      {canStartDelivery && (
                        <Button
                          data-testid="driver-pickup-button"
                          onClick={() => updateStatusMutation.mutate({ deliveryId: delivery.id, status: 'picked_up' })}
                          disabled={updateStatusMutation.isPending}
                          className="bg-blue-600 hover:bg-blue-700"
                        >
                          <Truck className="w-4 h-4 mr-2" />
                          Pick Up
                        </Button>
                      )}
                      {canComplete && (
                        <Button
                          data-testid="driver-deliver-button"
                          onClick={() => updateStatusMutation.mutate({ deliveryId: delivery.id, status: 'delivered' })}
                          disabled={updateStatusMutation.isPending}
                          className="bg-green-600 hover:bg-green-700"
                        >
                          <CheckCircle className="w-4 h-4 mr-2" />
                          Mark Delivered
                        </Button>
                      )}
                    </div>
                  </div>
                </CardContent>
              </Card>
            );
          })
        )}
      </div>

      {selectedOrderId && (
        <OrderDetailDialog 
          orderId={selectedOrderId} 
          onClose={() => setSelectedOrderId(null)} 
        />
      )}
    </div>
  );
}

function OrderDetailDialog({ orderId, onClose }: { orderId: string, onClose: () => void }) {
  const { data: order, isLoading } = useQuery({
    queryKey: ['order', orderId],
    queryFn: () => OrderAPI.getOrderDetail(orderId),
  });

  return (
    <Dialog open onOpenChange={onClose}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Order Details</DialogTitle>
        </DialogHeader>
        {isLoading || !order ? (
          <div className="space-y-3">
            <Skeleton className="h-4 w-full" />
            <Skeleton className="h-4 w-2/3" />
            <Skeleton className="h-4 w-1/2" />
          </div>
        ) : (
          <div className="space-y-4 text-sm">
            <div className="grid grid-cols-2 gap-2 text-muted-foreground">
              <span>Order ID:</span>
              <span className="text-foreground font-medium">{order.id.slice(0, 8)}</span>
              <span>Status:</span>
              <span className="text-foreground font-medium">{order.status}</span>
              <span>Total:</span>
              <span className="text-foreground font-medium">${Number(order.total).toFixed(2)}</span>
            </div>
            
            <div className="border-t pt-4">
              <h4 className="font-semibold mb-2">Items</h4>
              <ul className="space-y-2">
                {order.items?.map((item: any) => (
                  <li key={item.id} className="flex justify-between">
                    <span>{item.quantity}x {item.itemName}</span>
                    <span>${Number(item.itemPrice * item.quantity).toFixed(2)}</span>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
