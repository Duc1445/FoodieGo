import { useState, useRef, useEffect } from 'react';
import { Input } from '@foodiego/ui';
import { MapPin, Phone } from 'lucide-react';
import { useLocationStore } from '../../../shared/stores/useLocationStore';
import { LatLngPicker, type LatLngValue } from '../../../shared/components/LatLngPicker';

export type Coords = { latitude: number; longitude: number };

interface AddressFormProps {
  onChange: (address: string, phone: string, coords?: Coords) => void;
}

export function AddressForm({ onChange }: AddressFormProps) {
  const globalLocation = useLocationStore((state) => state.address);
  const [address, setAddress] = useState(globalLocation || '');
  const [phone, setPhone] = useState('');

  const addressRef = useRef(globalLocation || '');
  const phoneRef = useRef('');
  const coordsRef = useRef<Coords | undefined>(undefined);
  const [point, setPoint] = useState<LatLngValue | null>(null);

  useEffect(() => {
    if (globalLocation) {
      setAddress(globalLocation);
      addressRef.current = globalLocation;
      onChange(globalLocation, phoneRef.current, coordsRef.current);
    }
  }, [globalLocation]);

  return (
    <div className="space-y-4">
      <div>
        <label className="block text-sm font-medium mb-2">Delivery Address *</label>
        <div className="relative">
          <MapPin className="absolute left-3 top-3 w-4 h-4 text-muted-foreground" />
          <Input
            type="text"
            placeholder="Enter your delivery address"
            value={address}
            onChange={(e) => {
              const val = e.target.value;
              setAddress(val);
              addressRef.current = val;
              onChange(val, phoneRef.current, coordsRef.current);
            }}
            className="pl-10"
          />
        </div>
      </div>

      <div data-testid="address-map-picker">
        <label className="block text-sm font-medium mb-2">Chọn vị trí trên bản đồ</label>
        <LatLngPicker
          value={point}
          onChange={(v) => {
            setPoint(v);
            coordsRef.current = { latitude: v.lat, longitude: v.lng };
            onChange(addressRef.current, phoneRef.current, coordsRef.current);
          }}
        />
      </div>

      <div>
        <label className="block text-sm font-medium mb-2">Phone Number *</label>
        <div className="relative">
          <Phone className="absolute left-3 top-3 w-4 h-4 text-muted-foreground" />
          <Input
            type="tel"
            placeholder="Enter your phone number"
            value={phone}
            onChange={(e) => {
              const val = e.target.value;
              setPhone(val);
              phoneRef.current = val;
              onChange(addressRef.current, val, coordsRef.current);
            }}
            className="pl-10"
          />
        </div>
      </div>
    </div>
  );
}
