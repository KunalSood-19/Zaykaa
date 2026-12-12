import { createContext, useContext, useEffect, useMemo, useState } from 'react';

const CART_KEY = 'zaykaa_customer_cart';
const CartContext = createContext(null);

function loadCart() {
  try {
    const raw = localStorage.getItem(CART_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && Array.isArray(parsed.groups)) {
        return {
          groups: parsed.groups.filter(
            (g) => g && g.restaurantId && Array.isArray(g.items) && g.items.length > 0
          ),
        };
      }
      // Migrate legacy single-restaurant cart format transparently
      if (parsed && parsed.restaurantId && Array.isArray(parsed.items) && parsed.items.length > 0) {
        return {
          groups: [
            {
              restaurantId: parsed.restaurantId,
              restaurantName: parsed.restaurantName || 'Restaurant',
              items: parsed.items,
            },
          ],
        };
      }
    }
  } catch {
    // fall through to an empty cart
  }
  return { groups: [] };
}

function computeGroupTotals(group) {
  const subtotalPaise = group.items.reduce(
    (sum, item) => sum + Math.round((Number(item.price) || 0) * 100) * (item.quantity || 0),
    0
  );
  const deliveryFeePaise = subtotalPaise > 0 ? 4000 : 0;
  const taxPaise = Math.round(subtotalPaise * 0.05);
  const totalPaise = subtotalPaise + deliveryFeePaise + taxPaise;
  return {
    ...group,
    subtotal: subtotalPaise / 100,
    deliveryFee: deliveryFeePaise / 100,
    tax: taxPaise / 100,
    total: totalPaise / 100,
    itemCount: group.items.reduce((sum, item) => sum + (item.quantity || 0), 0),
    subtotalPaise,
    deliveryFeePaise,
    taxPaise,
    totalPaise,
  };
}

export function CartProvider({ children }) {
  const [cart, setCart] = useState(loadCart);

  useEffect(() => {
    try {
      localStorage.setItem(CART_KEY, JSON.stringify(cart));
    } catch {
      // storage can be unavailable
    }
  }, [cart]);

  const computed = useMemo(() => {
    const groups = cart.groups.map(computeGroupTotals);
    const subtotalPaise = groups.reduce((s, g) => s + g.subtotalPaise, 0);
    const deliveryFeePaise = groups.reduce((s, g) => s + g.deliveryFeePaise, 0);
    const taxPaise = groups.reduce((s, g) => s + g.taxPaise, 0);
    const totalPaise = subtotalPaise + deliveryFeePaise + taxPaise;
    const itemCount = groups.reduce((s, g) => s + g.itemCount, 0);
    const items = groups.flatMap((g) => g.items);

    return {
      groups,
      items,
      restaurantId: groups[0]?.restaurantId || null,
      restaurantName:
        groups.length > 1
          ? `${groups.length} restaurants`
          : groups[0]?.restaurantName || null,
      subtotal: subtotalPaise / 100,
      deliveryFee: deliveryFeePaise / 100,
      tax: taxPaise / 100,
      total: totalPaise / 100,
      itemCount,
    };
  }, [cart]);

  const value = useMemo(
    () => ({
      ...computed,
      quantityFor(itemId, restaurantId = null) {
        for (const group of cart.groups) {
          if (restaurantId && String(group.restaurantId) !== String(restaurantId)) continue;
          const found = group.items.find((item) => String(item.itemId) === String(itemId));
          if (found) return found.quantity || 0;
        }
        return 0;
      },
      addItem(item, restaurant) {
        if (!item || !restaurant) return { success: false };
        setCart((current) => {
          const restIdx = current.groups.findIndex(
            (g) => String(g.restaurantId) === String(restaurant.id)
          );
          if (restIdx === -1) {
            return {
              groups: [
                ...current.groups,
                {
                  restaurantId: restaurant.id,
                  restaurantName: restaurant.name || 'Restaurant',
                  items: [
                    {
                      itemId: item.itemId,
                      name: item.name,
                      price: Number(item.price) || 0,
                      quantity: 1,
                      isVeg: Boolean(item.isVeg),
                    },
                  ],
                },
              ],
            };
          }

          const groups = current.groups.map((group, idx) => {
            if (idx !== restIdx) return group;
            const existing = group.items.findIndex(
              (row) => String(row.itemId) === String(item.itemId)
            );
            const items =
              existing > -1
                ? group.items.map((row, index) =>
                    index === existing
                      ? { ...row, quantity: Math.min(20, (row.quantity || 0) + 1) }
                      : row
                  )
                : [
                    ...group.items,
                    {
                      itemId: item.itemId,
                      name: item.name,
                      price: Number(item.price) || 0,
                      quantity: 1,
                      isVeg: Boolean(item.isVeg),
                    },
                  ];
            return { ...group, restaurantName: restaurant.name || group.restaurantName, items };
          });

          return { groups };
        });
        return { success: true };
      },
      updateQuantity(itemId, delta, restaurantId = null) {
        setCart((current) => {
          const groups = current.groups
            .map((group) => {
              if (restaurantId && String(group.restaurantId) !== String(restaurantId)) {
                return group;
              }
              const items = group.items
                .map((row) =>
                  String(row.itemId) === String(itemId)
                    ? { ...row, quantity: Math.min(20, (row.quantity || 0) + delta) }
                    : row
                )
                .filter((row) => row.quantity > 0);
              return { ...group, items };
            })
            .filter((group) => group.items.length > 0);
          return { groups };
        });
      },
      removeItem(itemId, restaurantId = null) {
        setCart((current) => {
          const groups = current.groups
            .map((group) => {
              if (restaurantId && String(group.restaurantId) !== String(restaurantId)) {
                return group;
              }
              return {
                ...group,
                items: group.items.filter((row) => String(row.itemId) !== String(itemId)),
              };
            })
            .filter((group) => group.items.length > 0);
          return { groups };
        });
      },
      removeRestaurant(restaurantId) {
        setCart((current) => ({
          groups: current.groups.filter(
            (group) => String(group.restaurantId) !== String(restaurantId)
          ),
        }));
      },
      clearAndAdd(item, restaurant) {
        setCart({
          groups: [
            {
              restaurantId: restaurant.id,
              restaurantName: restaurant.name || 'Restaurant',
              items: [
                {
                  itemId: item.itemId,
                  name: item.name,
                  price: Number(item.price) || 0,
                  quantity: 1,
                  isVeg: Boolean(item.isVeg),
                },
              ],
            },
          ],
        });
        return { success: true };
      },
      clearCart() {
        setCart({ groups: [] });
      },
    }),
    [cart, computed]
  );

  return <CartContext.Provider value={value}>{children}</CartContext.Provider>;
}

export function useCart() {
  const context = useContext(CartContext);
  if (!context) throw new Error('useCart must be used inside CartProvider');
  return context;
}

// Cart: Manages item quantities across multiple restaurants, with per-restaurant price aggregation.
