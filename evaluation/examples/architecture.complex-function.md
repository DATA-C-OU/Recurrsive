# `architecture.complex-function`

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

## Python

As found, in `app/shipping.py`:

```python
def shipping(order: dict) -> float:
    price = 0.0
    if order["items"]:
        for item in order["items"]:
            if item["weight"] > 20:
                if order["country"] == "SE" or order["country"] == "NO":
                    if item["fragile"]:
                        price += 40
                    else:
                        price += 30
                elif order["express"]:
                    price += 50
                else:
                    price += 25
            elif item["weight"] > 5:
                if order["express"]:
                    if order["country"] == "SE":
                        price += 12
                    else:
                        price += 18
                else:
                    price += 9
            else:
                if order["express"]:
                    price += 7
                else:
                    price += 4
            if item["gift"]:
                if order["member"]:
                    price += 1
                else:
                    price += 3
        if order["member"] and price > 50:
            price = price * 0.9
        elif order["coupon"]:
            if order["coupon"]["kind"] == "free":
                price = 0
            else:
                price -= order["coupon"]["amount"]
        if price < 0:
            price = 0
    return price
```

As advised:

```python
NORDIC = {"SE", "NO"}


def heavy(item: dict, order: dict) -> float:
    if order["country"] in NORDIC:
        return 40 if item["fragile"] else 30
    return 50 if order["express"] else 25


def medium(order: dict) -> float:
    if not order["express"]:
        return 9
    return 12 if order["country"] == "SE" else 18


def wrapping(item: dict, order: dict) -> float:
    if not item["gift"]:
        return 0
    return 1 if order["member"] else 3


def item_price(item: dict, order: dict) -> float:
    if item["weight"] > 20:
        return heavy(item, order) + wrapping(item, order)
    if item["weight"] > 5:
        return medium(order) + wrapping(item, order)
    return (7 if order["express"] else 4) + wrapping(item, order)


def discounted(price: float, order: dict) -> float:
    if order["member"] and price > 50:
        return price * 0.9
    if not order["coupon"]:
        return price
    return 0 if order["coupon"]["kind"] == "free" else price - order["coupon"]["amount"]


def shipping(order: dict) -> float:
    price = sum(item_price(item, order) for item in order["items"])
    return max(0, discounted(price, order))
```

## Go

As found, in `shipping.go`:

```go
package main

type Item struct {
	Weight        int
	Fragile, Gift bool
}

type Order struct {
	Items           []Item
	Country         string
	Express, Member bool
	Discount        int
}

func shipping(order Order) int {
	price := 0
	if len(order.Items) > 0 {
		for _, item := range order.Items {
			if item.Weight > 20 {
				if order.Country == "SE" || order.Country == "NO" {
					if item.Fragile {
						price += 40
					} else {
						price += 30
					}
				} else if order.Express {
					price += 50
				} else {
					price += 25
				}
			} else if item.Weight > 5 {
				if order.Express {
					if order.Country == "SE" {
						price += 12
					} else {
						price += 18
					}
				} else {
					price += 9
				}
			} else {
				if order.Express {
					price += 7
				} else {
					price += 4
				}
			}
			if item.Gift {
				if order.Member {
					price++
				} else {
					price += 3
				}
			}
		}
		if order.Discount > 0 {
			price -= order.Discount
		}
		if price < 0 {
			price = 0
		}
	}
	return price
}
```

As advised:

```go
package main

type Item struct {
	Weight        int
	Fragile, Gift bool
}

type Order struct {
	Items           []Item
	Country         string
	Express, Member bool
	Discount        int
}

func shipping(order Order) int {
	price := -order.Discount
	for _, item := range order.Items {
		price += itemPrice(item, order) + wrapping(item, order)
	}
	return max(price, 0)
}

func itemPrice(item Item, order Order) int {
	switch {
	case item.Weight > 20:
		return heavy(item, order)
	case item.Weight > 5:
		return medium(order)
	case order.Express:
		return 7
	}
	return 4
}

func heavy(item Item, order Order) int {
	nordic := order.Country == "SE" || order.Country == "NO"
	switch {
	case nordic && item.Fragile:
		return 40
	case nordic:
		return 30
	case order.Express:
		return 50
	}
	return 25
}

func medium(order Order) int {
	switch {
	case !order.Express:
		return 9
	case order.Country == "SE":
		return 12
	}
	return 18
}

func wrapping(item Item, order Order) int {
	switch {
	case !item.Gift:
		return 0
	case order.Member:
		return 1
	}
	return 3
}
```
