import {
  CarFront,
  Clapperboard,
  HeartPulse,
  Package,
  ReceiptText,
  ShoppingBag,
  ShoppingBasket,
  UtensilsCrossed,
  type LucideIcon,
} from 'lucide-react-native';

import { getCategoryColor } from '@/theme';

const CATEGORY_ICONS: Record<string, LucideIcon> = {
  Groceries: ShoppingBasket,
  Dining: UtensilsCrossed,
  Transport: CarFront,
  Shopping: ShoppingBag,
  'Bills & Utilities': ReceiptText,
  Health: HeartPulse,
  Entertainment: Clapperboard,
  Other: Package,
};

interface Props {
  name: string;
  size?: number;
  /** Defaults to the category accent color. */
  color?: string;
  strokeWidth?: number;
}

/** Professional vector icon for a category (replaces the old emoji glyphs). */
export function CategoryIcon({ name, size = 18, color, strokeWidth = 2 }: Props) {
  const Icon = CATEGORY_ICONS[name] ?? Package;
  return (
    <Icon
      size={size}
      color={color ?? getCategoryColor(name)}
      strokeWidth={strokeWidth}
    />
  );
}
