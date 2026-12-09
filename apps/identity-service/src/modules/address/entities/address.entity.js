export class AddressEntity {
  constructor(data) {
    this.id = data.id;
    this.userId = data.user_id;
    this.address = data.address;
    this.phone = data.phone;
    this.isDefault = data.is_default;
    this.isActive = data.is_active;
    this.latitude = data.latitude == null ? null : Number(data.latitude);
    this.longitude = data.longitude == null ? null : Number(data.longitude);
    this.cityId = data.city_id ?? null;
    this.createdAt = data.created_at;
    this.updatedAt = data.updated_at;
  }
}
