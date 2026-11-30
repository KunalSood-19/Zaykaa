import { createContext, useContext, useEffect, useMemo, useState } from 'react';

const CART_KEY = 'zaykaa_customer_cart';
const CartContext = createContext(null);

function loadCart() {
  try {
    const raw = localStorage.getItem(CART_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && Array.isArray(parsed.items)) {
        return {
          restaurantId: parsed.restaurantId || null,
          restaurantName: parsed.restaurantName || null,
          items: parsed.items,
        };
      }
    }
  } catch {
    // fall through to an empty cart
  }
  return { restaurantId: null, restaurantName: null, items: [] };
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

  const totals = useMemo(() => {
    const subtotalPaise = cart.items.reduce(
      (sum, item) => sum + Math.round((Number(item.price) || 0) * 100) * (item.quantity || 0),
      0
    );
    const deliveryFeePaise = subtotalPaise > 0 ? 4000 : 0;
    const taxPaise = Math.round(subtotalPaise * 0.05);
    const totalPaise = subtotalPaise + deliveryFeePaise + taxPaise;
    return {
      subtotal: subtotalPaise / 100,
      deliveryFee: deliveryFeePaise / 100,
      tax: taxPaise / 100,
      total: totalPaise / 100,
      itemCount: cart.items.reduce((sum, item) => sum + (item.quantity || 0), 0),
    };
  }, [cart]);

  const value = useMemo(
    () => ({
      ...cart,
      ...totals,
      quantityFor(itemId) {
        const found = cart.items.find((item) => String(item.itemId) === String(itemId));
        return found?.quantity || 0;
      },
      addItem(item, restaurant) {
        if (!item || !restaurant) return { success: false };
        if (
          cart.restaurantId &&
          cart.items.length > 0 &&
          String(cart.restaurantId) !== String(restaurant.id)
        ) {
          return {
            conflict: true,
            currentRestaurant: cart.restaurantName || 'another restaurant',
            newRestaurant: restaurant.name || 'this restaurant',
            item,
            restaurant,
          };
        }
        setCart((current) => {
          const existing = current.items.findIndex(
            (row) => String(row.itemId) === String(item.itemId)
          );
          const items =
            existing > -1
              ? current.items.map((row, index) =>
                  index === existing
                    ? { ...row, quantity: Math.min(20, (row.quantity || 0) + 1) }
                    : row
                )
              : [
                  ...current.items,
                  {
                    itemId: item.itemId,
                    name: item.name,
                    price: Number(item.price) || 0,
                    quantity: 1,
                    isVeg: Boolean(item.isVeg),
                  },
                ];
          return { restaurantId: restaurant.id, restaurantName: restaurant.name, items };
        });
        return { success: true };
      },
      updateQuantity(itemId, delta) {
        setCart((current) => {
          const items = current.items
            .map((row) =>
              String(row.itemId) === String(itemId)
                ? { ...row, quantity: Math.min(20, (row.quantity || 0) + delta) }
                : row
            )
            .filter((row) => row.quantity > 0);
          if (!items.length) {
            return { restaurantId: null, restaurantName: null, items: [] };
          }
          return { ...current, items };
        });
      },
      removeItem(itemId) {
        setCart((current) => {
          const items = current.items.filter(
            (row) => String(row.itemId) !== String(itemId)
          );
          return items.length
            ? { ...current, items }
            : { restaurantId: null, restaurantName: null, items: [] };
        });
      },
      clearAndAdd(item, restaurant) {
        setCart({
          restaurantId: restaurant.id,
          restaurantName: restaurant.name,
          items: [
            {
              itemId: item.itemId,
              name: item.name,
              price: Number(item.price) || 0,
              quantity: 1,
              isVeg: Boolean(item.isVeg),
            },
          ],
        });
        return { success: true };
      },
      clearCart() {
        setCart({ restaurantId: null, restaurantName: null, items: [] });
      },
    }),
    [cart, totals]
  );

  return <CartContext.Provider value={value}>{children}</CartContext.Provider>;
}

export function useCart() {
  const context = useContext(CartContext);
  if (!context) throw new Error('useCart must be used inside CartProvider');
  return context;
}

// Cart: Manages item quantities, single-restaurant cart constraints, and price aggregation.
