# `architecture.knowledge-concentration`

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
Ana, 14 commits, the last 3 days ago: feat: another price
  src/shipping.ts
Ben, 11 commits, the last 4 days ago: feat: the catalog
  src/catalog.ts
Cai, 11 commits, the last 5 days ago: feat: the basket
  src/basket.ts
```

Later:

```history
60 days later
Ben, 4 commits, the last 1 day ago: feat: prices by region, reviewed by Ana
  src/shipping.ts
```
