import { create } from 'zustand';

// Online / test-driving flags live outside the dashboard page so GPS keeps running after navigation.
interface DriverState {
  online: boolean;
  driving: boolean;
  setOnline: (v: boolean) => void;
  setDriving: (v: boolean) => void;
}

export const useDriverStore = create<DriverState>((set) => ({
  online: false,
  driving: false,
  setOnline: (online) => set({ online }),
  setDriving: (driving) => set({ driving }),
}));
