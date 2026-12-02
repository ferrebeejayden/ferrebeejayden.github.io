/** Option lists shared by onboarding and profile editing. */
export const EQUIPMENT_ACCESS = [
  { value: 'commercial_gym', label: 'Commercial gym' },
  { value: 'home_gym', label: 'Home gym (rack & barbell)' },
  { value: 'dumbbells', label: 'Dumbbells' },
  { value: 'machines', label: 'Machines & cables' },
  { value: 'kettlebells', label: 'Kettlebells' },
  { value: 'bands', label: 'Resistance bands' },
  { value: 'bodyweight', label: 'Bodyweight only' },
  { value: 'cardio', label: 'Cardio equipment' },
];

export const DIETS = ['No preference', 'Vegetarian', 'Vegan', 'Pescatarian', 'Keto / low carb', 'Halal', 'Kosher', 'Dairy-free', 'Gluten-free'];
export const ALLERGENS = ['Peanuts', 'Tree nuts', 'Milk', 'Eggs', 'Wheat', 'Soy', 'Fish', 'Shellfish', 'Sesame'];

export const EXPERIENCE_OPTIONS = [
  { value: 'beginner', label: 'Beginner', hint: 'Under a year of consistent training' },
  { value: 'intermediate', label: 'Intermediate', hint: '1–3 years' },
  { value: 'advanced', label: 'Advanced', hint: '3+ years, structured programming' },
] as const;
