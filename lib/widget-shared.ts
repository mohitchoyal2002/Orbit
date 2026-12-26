export const WIDGET_CONSENT_VERSION = "orbit-widget-2026-12-v2";
export const ANALYTICS_NOTICE = "Allow this business and OrbitFlow to save the pages you visit, the services you view, how far you scroll and your active time, and to link this activity to a request you send. No typed fields or screen recordings are collected. This is optional; you can send a request without it.";
export const CONTACT_NOTICE = "I agree that this business may store these details in OrbitFlow and contact me about this request by phone or email.";
// Earlier wording. People who agreed to it did not agree to offers.
export const WHATSAPP_UPDATES_NOTICE = "Also send me course information and follow-ups on WhatsApp. I can reply STOP to opt out.";
export const WHATSAPP_NOTICE = "Also send me updates, offers and follow-ups on WhatsApp. I can reply STOP to opt out.";
export const WHATSAPP_NOTICE_VERSION = 2;
// What a business offers, as the visitor picks it in the form. The code and the database still call these courses, from the first coaching clients.
export const MAX_SERVICES = 12;
export type WidgetSite = {id:string;client_id:string;name:string;origins:string;privacy_url:string;courses:string;color:string;enabled:number;tracking_enabled:number;retention_days:number;created_at:number;updated_at:number};
export type WidgetCourse = {id:string;label:string};
export const starterServices:WidgetCourse[] = [{id:"general",label:"General question"}];
export const defaultWidgetCourses:WidgetCourse[] = [{id:"mern",label:"Full-stack development"},{id:"data-science",label:"Data science"},{id:"data-analytics",label:"Data analytics"},{id:"java",label:"Java"},{id:"python",label:"Python"},{id:"testing",label:"Software testing"},{id:"undecided",label:"Help me choose"}];
export function embedCode(id:string,origin="https://www.orbitflow.work") {
  return `<script src="${origin}/widget/v1.js" data-orbit-site="${id}" defer></script>`;
}
