// The choices in the contact form on the website. The browser and the server share them.
export const enquiryGoals = ["Website leads", "WhatsApp chats and offers", "Website tracking", "AI calling", "Something else"] as const;
export const enquiryPlans = ["Not decided yet", "Basic", "AI Premium", "Custom"] as const;
export type EnquiryGoal = typeof enquiryGoals[number];
export type EnquiryPlan = typeof enquiryPlans[number];
