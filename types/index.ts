export type Product = {
  id: string;
  name: string;
  brand: string;
  category: string;
  unit: string;
  price: number;
  stock: number;
  image_url: string;
  description: string;
  is_active: boolean;
};

export type Banner = {
  id: string;
  image_url: string;
  title: string;
  link: string;
  is_active: boolean;
};

export type User = {
  email: string;
  name: string;
  role: 'admin' | 'customer';
  is_member: boolean;
};

export type CartItem = {
  product_id: string;
  product_name: string;
  unit: string;
  price: number;
  qty: number;
  maxStock: number;
};