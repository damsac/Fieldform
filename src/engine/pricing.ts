import { MATERIAL_MAP } from "./materials.js";
import type { GeometryRecipe, Quote } from "./types.js";

export function quoteDesign(recipe: GeometryRecipe, volumeMm3: number, quantity: 1 | 5 | 25): Quote {
  const material = MATERIAL_MAP[recipe.material];
  const volumeCm3 = Math.max(1, volumeMm3 / 1000);
  const discount = quantity === 25 ? 0.66 : quantity === 5 ? 0.82 : 1;
  const featureCount = recipe.features.length + recipe.parts.length;
  const matCost = Math.max(8, volumeCm3 * material.costPerCm3);
  const machine = material.setupFee / Math.pow(quantity, 0.55) + featureCount * 1.4;
  const finish = material.finishFee * (quantity === 1 ? 1 : 0.75);
  const unitPrice = Math.round((matCost + machine + finish) * discount);
  const shippingBase = recipe.process === "sew" || recipe.process === "print" ? 11 : recipe.process === "sheet" ? 8 : 36;
  const shipping = shippingBase + Math.floor(quantity / 5) * 4;
  return {
    unitPrice,
    quantity,
    discountPct: quantity === 25 ? 34 : quantity === 5 ? 18 : 0,
    shipping,
    total: unitPrice * quantity + shipping,
    leadTime: material.leadTime,
  };
}
