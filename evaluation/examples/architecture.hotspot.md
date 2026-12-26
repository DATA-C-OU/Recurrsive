# `architecture.hotspot`

## TypeScript

As found, in `src/shipping.ts`:

```ts
export interface Order {
  items: Array<{ weight: number; fragile: boolean; gift: boolean }>;
  country: string; express: boolean; member: boolean;
  coupon?: { kind: string; amount: number };
}

export function shipping(order: Order): number {
  let price = 0;
  if (order.items.length > 0) {
    for (const item of order.items) {
      if (item.weight > 20) {
        if (order.country === 'SE' || order.country === 'NO') {
          price += item.fragile ? 40 : 30;
        } else if (order.express) {
          price += item.fragile ? 60 : 50;
        } else {
          price += 25;
        }
      } else if (item.weight > 5) {
        if (order.express) {
          price += order.country === 'SE' ? 12 : 18;
        } else {
          price += 9;
        }
      } else {
        price += order.express ? 7 : 4;
      }
      if (item.gift) {
        if (order.member) {
          price += 1;
        } else {
          price += 3;
        }
      }
    }
    if (order.member && price > 50) {
      price = price * 0.9;
    } else if (order.coupon) {
      if (order.coupon.kind === 'free') {
        price = 0;
      } else {
        price -= order.coupon.amount;
      }
    }
    if (price < 0) {
      price = 0;
    }
  }
  return price;
}
```

```history
Ana, 9 commits, the last 6 days ago: feat: another price
  src/shipping.ts
Ben, 1 commit, the last 20 days ago: feat: the catalog
  src/catalog/page-{1..12}.ts
```

As advised:

```ts
interface Item { weight: number; fragile: boolean; gift: boolean }
export interface Order {
  items: Item[];
  country: string; express: boolean; member: boolean;
  coupon?: { kind: string; amount: number };
}

const NORDIC = new Set(['SE', 'NO']);

/** What one item costs to send, by its weight. */
function heavy(item: Item, order: Order): number {
  if (NORDIC.has(order.country)) return item.fragile ? 40 : 30;
  if (order.express) return item.fragile ? 60 : 50;
  return 25;
}

function medium(order: Order): number {
  if (!order.express) return 9;
  return order.country === 'SE' ? 12 : 18;
}

function itemPrice(item: Item, order: Order): number {
  const wrapping = item.gift ? (order.member ? 1 : 3) : 0;
  if (item.weight > 20) return heavy(item, order) + wrapping;
  if (item.weight > 5) return medium(order) + wrapping;
  return (order.express ? 7 : 4) + wrapping;
}

function discounted(price: number, order: Order): number {
  if (order.member && price > 50) return price * 0.9;
  if (!order.coupon) return price;
  return order.coupon.kind === 'free' ? 0 : price - order.coupon.amount;
}

export function shipping(order: Order): number {
  const price = order.items.reduce((sum, item) => sum + itemPrice(item, order), 0);
  return Math.max(0, discounted(price, order));
}
```
