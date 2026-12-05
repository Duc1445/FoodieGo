import { Card, CardHeader, CardTitle, CardContent, Skeleton, Badge, Button } from '@foodiego/ui';
import { useQuery } from '@tanstack/react-query';
import { getMerchantOrders } from '../../shared/services/merchant.api';
import { Package, ArrowRight } from 'lucide-react';
import { EmptyState } from '../../shared/components/EmptyState';
import { MerchantAccept } from '../components/MerchantAccept';
import { Link } from 'react-router-dom';

export function MerchantOrdersPage() {
  const { data: orders, isLoading } = useQuery({
    queryKey: ['merchantOrders'],
    queryFn: getMerchantOrders,
    refetchInterval: 15000, // 15s polling
  });

  return (
    <div className="p-8 max-w-6xl mx-auto space-y-8 bg-white text-black">
      <div className="bg-card text-card-foreground p-6 rounded-lg shadow-sm border">
        <h1 className="text-3xl font-bold tracking-tight">Orders</h1>
        <p className="text-muted-foreground mt-2">Manage your incoming orders.</p>
      </div>

      <Card className="bg-card text-card-foreground">
        <CardHeader>
          <CardTitle>Recent Orders</CardTitle>
        </CardHeader>
        <CardContent>
          {isLoading ? (
            <div className="space-y-4">
              <Skeleton className="h-16 w-full" />
              <Skeleton className="h-16 w-full" />
              <Skeleton className="h-16 w-full" />
            </div>
          ) : !orders || orders.length === 0 ? (
            <EmptyState 
              icon={Package}
              title="No orders yet"
              description="Your restaurant has not received any orders yet."
            />
          ) : (
            <div className="space-y-4">
              {orders.map((order) => (
                <div key={order.id} data-testid="merchant-order-row" className={`flex justify-between items-center p-4 border rounded-md bg-card text-card-foreground ${order.status === 'CREATED' && !order.merchantAcceptedAt ? 'border-yellow-500 ring-1 ring-yellow-300' : 'border-border'}`}>
                  <div>
                    <p className="font-semibold text-foreground">Order #{order.id.slice(0,8)}</p>
                    <p className="text-sm text-muted-foreground">
                      {new Date(order.createdAt).toLocaleString()}
                    </p>
                    <p className="font-medium text-foreground">${Number(order.total).toFixed(2)}</p>
                  </div>
                  
                  <div className="flex items-center gap-4">
                    <Badge data-testid="order-status-badge" variant={order.status === 'DELIVERED' || order.status === 'PICKED_UP' ? 'default' : 'secondary'}>
                      {order.status}
                    </Badge>
                    
                    <MerchantAccept orderId={order.id} status={order.status} merchantAcceptedAt={order.merchantAcceptedAt} paymentStatus={order.paymentStatus} />
                    <Link to={`/merchant/orders/${order.id}`}>
                      <Button variant="outline" size="sm">
                        View Details
                        <ArrowRight className="w-4 h-4 ml-2" />
                      </Button>
                    </Link>
                    
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
