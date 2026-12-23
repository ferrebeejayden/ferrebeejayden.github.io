/**
 * Nutrition repository (public surface). Implementation is split by concern under
 * ./nutrition/. Home dashboard entry points: `dayTotals(date)` and `mealTotals(date)`.
 */
export * from './nutrition/checkins';
export * from './nutrition/common';
export * from './nutrition/days';
export * from './nutrition/entries';
export * from './nutrition/foods';
export * from './nutrition/onlineCache';
export * from './nutrition/plans';
export * from './nutrition/prefs';
export * from './nutrition/recipes';
export * from './nutrition/savedMeals';
export * from './nutrition/slots';
