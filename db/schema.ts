import { index, integer, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";

export const enquiries = sqliteTable("enquiries", {
  id: text("id").primaryKey(),
  reference: text("reference").notNull(),
  payloadHash: text("payload_hash").notNull(),
  name: text("name").notNull(),
  email: text("email").notNull(),
  company: text("company").notNull(),
  goal: text("goal").notNull(),
  plan: text("plan").notNull(),
  message: text("message").notNull(),
  status: text("status", { enum: ["new", "contacted", "closed"] }).notNull().default("new"),
  createdAt: integer("created_at").notNull(),
  updatedAt: integer("updated_at").notNull(),
}, table => [uniqueIndex("idx_enquiries_reference").on(table.reference), index("idx_enquiries_created_at").on(table.createdAt)]);

export const rateLimits = sqliteTable("rate_limits", {
  key: text("key").primaryKey(),
  hits: integer("hits").notNull().default(1),
  expiresAt: integer("expires_at").notNull(),
}, table => [index("idx_rate_limits_expiry").on(table.expiresAt)]);

// Client operations are deliberately separate from the studio's sales enquiries.
export const clients = sqliteTable("clients", {
  id: text("id").primaryKey(), name: text("name").notNull(),
  intakeKeyHash: text("intake_key_hash").notNull(), active: integer("active").notNull().default(1),
  trackingEnabled: integer("tracking_enabled").notNull().default(1),
  whatsappEnabled: integer("whatsapp_enabled").notNull().default(0),
  whatsappOfferLimit: integer("whatsapp_offer_limit"),
  archivedAt: integer("archived_at"),
  createdAt: integer("created_at").notNull(),
});
export const workspaceActivity = sqliteTable("workspace_activity", {
  id: text("id").primaryKey(), clientId: text("client_id").notNull(),
  workspaceName: text("workspace_name").notNull(), action: text("action").notNull(),
  createdAt: integer("created_at").notNull(),
}, t => [index("idx_workspace_activity_created").on(t.createdAt), index("idx_workspace_activity_client_created").on(t.clientId,t.createdAt)]);
// A client's logo as a data URL, and the colours its dashboard theme is made from. No row means the OrbitFlow look.
export const workspaceBrands = sqliteTable("workspace_brands", {
  clientId: text("client_id").primaryKey().references(() => clients.id),
  image: text("image").notNull(), accent: text("accent").notNull(), base: text("base").notNull(),
  highlight: text("highlight").notNull(), mode: text("mode").notNull(), backdrop: text("backdrop").notNull(),
  updatedAt: integer("updated_at").notNull(),
});
// Choices the studio owner makes for the whole platform. A missing row means the default.
export const platformSettings = sqliteTable("platform_settings", {
  key: text("key").primaryKey(), value: text("value").notNull(),
  updatedAt: integer("updated_at").notNull(), updatedBy: text("updated_by").notNull(),
});
// One row per Razorpay subscription. `live` is 0 for Razorpay test mode, which never counts once live keys are set.
export const subscriptions = sqliteTable("subscriptions", {
  id: text("id").primaryKey(), clientId: text("client_id").notNull().references(() => clients.id),
  plan: text("plan").notNull(), live: integer("live").notNull(),
  // The currency never changes, so it also belongs to every payment. The method is known after the first payment.
  currency: text("currency").notNull().default("INR"), method: text("method"),
  status: text("status").notNull().default("created"),
  paidUntil: integer("paid_until"),
  startedAt: integer("started_at"),
  failedAt: integer("failed_at"),
  createdBy: text("created_by").notNull(),
  syncedAt: integer("synced_at").notNull(), createdAt: integer("created_at").notNull(),
}, t => [index("idx_subscriptions_client").on(t.clientId, t.live, t.createdAt)]);
// Amounts are in paise.
export const subscriptionPayments = sqliteTable("subscription_payments", {
  id: text("id").primaryKey(),
  subscriptionId: text("subscription_id").notNull().references(() => subscriptions.id),
  clientId: text("client_id").notNull().references(() => clients.id),
  live: integer("live").notNull(), amount: integer("amount").notNull(),
  refunded: integer("refunded").notNull().default(0), paidAt: integer("paid_at").notNull(),
  invoiceId: text("invoice_id").notNull(), email: text("email").notNull().default(""), method: text("method").notNull().default("upi"),
  periodStart: integer("period_start"), periodEnd: integer("period_end"),
}, t => [index("idx_subscription_payments_client").on(t.clientId, t.paidAt)]);
export const supportRequests = sqliteTable("support_requests", {
  id: text("id").primaryKey(),
  userId: text("user_id").notNull(),
  email: text("email").notNull(),
  message: text("message").notNull(),
  createdAt: integer("created_at").notNull(),
  resolvedAt: integer("resolved_at"),
  emailStatus: text("email_status").notNull().default("pending"),
  emailFirstAttemptAt: integer("email_first_attempt_at"),
  emailAttemptAt: integer("email_attempt_at"),
  providerId: text("provider_id"),
}, t => [index("idx_support_requests_created").on(t.createdAt), index("idx_support_requests_user_created").on(t.userId,t.createdAt)]);
export const memberships = sqliteTable("memberships", {
  id: text("id").primaryKey(), clientId: text("client_id").notNull().references(() => clients.id),
  email: text("email").notNull(), userId: text("user_id"),
  role: text("role").notNull().default("operator"),
  active: integer("active").notNull().default(1), createdAt: integer("created_at").notNull(),
}, t => [uniqueIndex("idx_memberships_email").on(t.clientId, t.email), index("idx_memberships_user").on(t.userId, t.active)]);
export const leads = sqliteTable("leads", {
  id: text("id").primaryKey(), clientId: text("client_id").notNull().references(() => clients.id),
  externalRef: text("external_ref").notNull(), payloadHash: text("payload_hash").notNull(),
  name: text("name").notNull(), email: text("email").notNull(), phone: text("phone").notNull().default(""),
  brief: text("brief").notNull().default(""), status: text("status").notNull().default("new"),
  consentEvidence: text("consent_evidence").notNull().default(""), consentAt: integer("consent_at"),
  callConsentAt: integer("call_consent_at"), callConsentEvidence: text("call_consent_evidence").notNull().default(""),
  optedOutAt: integer("opted_out_at"), firstResponseAt: integer("first_response_at"),
  followUpAt: integer("follow_up_at"), createdAt: integer("created_at").notNull(), updatedAt: integer("updated_at").notNull(),
}, t => [uniqueIndex("idx_leads_source").on(t.clientId, t.externalRef), index("idx_leads_client_created").on(t.clientId, t.createdAt), index("idx_leads_follow_up").on(t.clientId, t.followUpAt), index("idx_leads_client_phone").on(t.clientId, t.phone)]);
export const workflows = sqliteTable("workflows", {
  id: text("id").primaryKey(), clientId: text("client_id").notNull().references(() => clients.id),
  template: text("template").notNull(), enabled: integer("enabled").notNull().default(0),
}, t => [uniqueIndex("idx_workflows_template").on(t.clientId, t.template)]);
export const jobs = sqliteTable("workflow_jobs", {
  id: text("id").primaryKey(), clientId: text("client_id").notNull().references(() => clients.id),
  leadId: text("lead_id").references(() => leads.id), action: text("action").notNull(),
  status: text("status").notNull().default("pending"), attempts: integer("attempts").notNull().default(0),
  nextAt: integer("next_at").notNull(), leaseUntil: integer("lease_until"), claimToken: text("claim_token"),
  payload: text("payload"), providerId: text("provider_id"), errorCode: text("error_code"),
  createdAt: integer("created_at").notNull(), updatedAt: integer("updated_at").notNull(), finishedAt: integer("finished_at"),
}, t => [index("idx_jobs_due").on(t.status, t.nextAt), index("idx_jobs_client_created").on(t.clientId, t.createdAt)]);
export const alerts = sqliteTable("operation_alerts", {
  id: text("id").primaryKey(), clientId: text("client_id").notNull().references(() => clients.id),
  jobId: text("job_id").notNull().references(() => jobs.id), code: text("code").notNull(),
  acknowledgedAt: integer("acknowledged_at"), createdAt: integer("created_at").notNull(),
}, t => [uniqueIndex("idx_alert_job").on(t.jobId), index("idx_alert_client").on(t.clientId, t.createdAt)]);
export const onboarding = sqliteTable("onboarding", {
  id: text("id").primaryKey(), clientId: text("client_id").notNull().references(() => clients.id),
  item: text("item").notNull(), completed: integer("completed").notNull().default(0),
  updatedBy: text("updated_by").notNull(), updatedAt: integer("updated_at").notNull(),
}, t => [uniqueIndex("idx_onboarding_item").on(t.clientId, t.item)]);
export const caseStudies = sqliteTable("case_studies", {
  id: text("id").primaryKey(), clientId: text("client_id").notNull().references(() => clients.id),
  title: text("title").notNull(), body: text("body").notNull(), contentHash: text("content_hash").notNull(),
  status: text("status").notNull().default("draft"), approvedHash: text("approved_hash"), approvedBy: text("approved_by"),
  approvedAt: integer("approved_at"), revokedAt: integer("revoked_at"), updatedAt: integer("updated_at").notNull(),
}, t => [index("idx_case_client").on(t.clientId)]);
export const consentEvents = sqliteTable("case_consent_events", {
  id: text("id").primaryKey(), caseId: text("case_id").notNull().references(() => caseStudies.id),
  action: text("action").notNull(), contentHash: text("content_hash").notNull(),
  actor: text("actor").notNull(), createdAt: integer("created_at").notNull(),
});
export const reports = sqliteTable("monthly_reports", {
  id: text("id").primaryKey(), clientId: text("client_id").notNull().references(() => clients.id),
  month: text("month").notNull(), metrics: text("metrics").notNull(), generatedAt: integer("generated_at").notNull(),
}, t => [uniqueIndex("idx_reports_month").on(t.clientId, t.month)]);
export const featureRequests = sqliteTable("feature_requests", {
  id: text("id").primaryKey(), clientId: text("client_id").notNull().references(() => clients.id),
  category: text("category").notNull(), description: text("description").notNull(),
  actor: text("actor").notNull(), createdAt: integer("created_at").notNull(),
}, t => [index("idx_requests_client").on(t.clientId, t.createdAt)]);

// One WhatsApp Business number per workspace. The access token and PIN are stored encrypted.
export const whatsappAccounts = sqliteTable("whatsapp_accounts", {
  clientId: text("client_id").primaryKey().references(() => clients.id),
  wabaId: text("waba_id").notNull(), phoneId: text("phone_id"),
  displayPhone: text("display_phone").notNull().default(""), verifiedName: text("verified_name").notNull().default(""),
  token: text("token"), tokenExpiresAt: integer("token_expires_at"), pin: text("pin"),
  status: text("status").notNull().default("connected"), errorCode: text("error_code"),
  quality: text("quality"), limitTier: text("limit_tier"), onApp: integer("on_app").notNull().default(0),
  connectedBy: text("connected_by").notNull(), connectedAt: integer("connected_at").notNull(), updatedAt: integer("updated_at").notNull(),
}, t => [uniqueIndex("idx_whatsapp_accounts_phone").on(t.phoneId), index("idx_whatsapp_accounts_waba").on(t.wabaId)]);
export const whatsappTemplates = sqliteTable("whatsapp_templates", {
  id: text("id").primaryKey(), clientId: text("client_id").notNull().references(() => clients.id),
  metaId: text("meta_id").notNull(), name: text("name").notNull(), title: text("title").notNull(), language: text("language").notNull(),
  category: text("category").notNull(), status: text("status").notNull(), reason: text("reason"),
  format: text("format").notNull().default("named"), sendable: integer("sendable").notNull().default(1),
  header: text("header").notNull().default(""), body: text("body").notNull(), footer: text("footer").notNull().default(""),
  buttons: text("buttons").notNull().default("[]"),
  createdAt: integer("created_at").notNull(), updatedAt: integer("updated_at").notNull(),
}, t => [uniqueIndex("idx_whatsapp_templates_name").on(t.clientId, t.name, t.language)]);
export const whatsappCampaigns = sqliteTable("whatsapp_campaigns", {
  id: text("id").primaryKey(), clientId: text("client_id").notNull().references(() => clients.id),
  templateId: text("template_id").notNull().references(() => whatsappTemplates.id), title: text("title").notNull(),
  audience: text("audience").notNull(), status: text("status").notNull().default("sending"), errorCode: text("error_code"),
  createdBy: text("created_by").notNull(), createdAt: integer("created_at").notNull(),
  startedAt: integer("started_at").notNull(), updatedAt: integer("updated_at").notNull(),
}, t => [index("idx_whatsapp_campaigns_client").on(t.clientId, t.createdAt), index("idx_whatsapp_campaigns_status").on(t.status)]);
// WhatsApp can hide the phone number of people with a username, so a contact has a phone, a WhatsApp user ID, or both.
export const whatsappContacts = sqliteTable("whatsapp_contacts", {
  id: text("id").primaryKey(), clientId: text("client_id").notNull().references(() => clients.id),
  phone: text("phone"), userId: text("user_id"), name: text("name").notNull().default(""),
  optedOutAt: integer("opted_out_at"), optOutSource: text("opt_out_source"),
  lastInboundAt: integer("last_inbound_at"), lastMessageAt: integer("last_message_at"), readAt: integer("read_at"),
  createdAt: integer("created_at").notNull(),
}, t => [uniqueIndex("idx_whatsapp_contacts_phone").on(t.clientId, t.phone), uniqueIndex("idx_whatsapp_contacts_user").on(t.clientId, t.userId), index("idx_whatsapp_contacts_recent").on(t.clientId, t.lastMessageAt)]);
export const whatsappMessages = sqliteTable("whatsapp_messages", {
  id: text("id").primaryKey(), clientId: text("client_id").notNull().references(() => clients.id),
  contactId: text("contact_id").notNull().references(() => whatsappContacts.id), campaignId: text("campaign_id").references(() => whatsappCampaigns.id),
  direction: text("direction").notNull(), kind: text("kind").notNull().default("text"), body: text("body").notNull(),
  template: text("template"), mediaId: text("media_id"), status: text("status").notNull(),
  providerId: text("provider_id"), errorCode: text("error_code"), charge: text("charge"),
  attempts: integer("attempts").notNull().default(0), leaseUntil: integer("lease_until"), claimToken: text("claim_token"),
  sendAt: integer("send_at").notNull(), createdAt: integer("created_at").notNull(), updatedAt: integer("updated_at").notNull(),
}, t => [index("idx_whatsapp_messages_month").on(t.clientId, t.sendAt), index("idx_whatsapp_messages_thread").on(t.clientId, t.contactId, t.createdAt), index("idx_whatsapp_messages_due").on(t.status, t.sendAt), index("idx_whatsapp_messages_provider").on(t.clientId, t.providerId), index("idx_whatsapp_messages_campaign").on(t.campaignId, t.status)]);

export const coachingSettings = sqliteTable("coaching_settings", {
  clientId: text("client_id").primaryKey().references(() => clients.id),
  isDemo: integer("is_demo").notNull().default(1), createdAt: integer("created_at").notNull(),
});
export const coachingStudents = sqliteTable("coaching_students", {
  leadId: text("lead_id").primaryKey().references(() => leads.id), clientId: text("client_id").notNull().references(() => clients.id),
  phone: text("phone").notNull(), course: text("course").notNull(), centre: text("centre").notNull().default("Bhawarkua"),
  learningMode: text("learning_mode").notNull().default("Undecided"), source: text("source").notNull(),
  stage: text("stage").notNull().default("new"), background: text("background").notNull().default(""),
  assignedTo: text("assigned_to").notNull().default(""), handoff: integer("handoff").notNull().default(0),
  lastInboundAt: integer("last_inbound_at"), offeredSlots: text("offered_slots").notNull().default("[]"),
}, t => [uniqueIndex("idx_coaching_phone").on(t.clientId,t.phone),index("idx_coaching_stage").on(t.clientId,t.stage)]);
export const coachingSlots = sqliteTable("coaching_slots", {
  id: text("id").primaryKey(),clientId: text("client_id").notNull().references(() => clients.id),course: text("course").notNull(),
  centre: text("centre").notNull(),startsAt: integer("starts_at").notNull(),capacity: integer("capacity").notNull().default(1),
}, t => [index("idx_coaching_slots_time").on(t.clientId,t.startsAt)]);
export const coachingBookings = sqliteTable("coaching_bookings", {
  leadId: text("lead_id").primaryKey().references(() => leads.id),id: text("id").notNull(),
  clientId: text("client_id").notNull().references(() => clients.id),slotId: text("slot_id").notNull().references(() => coachingSlots.id),
  status: text("status").notNull().default("confirmed"),updatedAt: integer("updated_at").notNull(),
}, t => [uniqueIndex("idx_coaching_booking_version").on(t.id),index("idx_coaching_bookings_slot").on(t.clientId,t.slotId,t.status)]);
export const coachingMessages = sqliteTable("coaching_messages", {
  id: text("id").primaryKey(),clientId: text("client_id").notNull().references(() => clients.id),leadId: text("lead_id").notNull().references(() => leads.id),
  direction: text("direction").notNull(),kind: text("kind").notNull().default("text"),body: text("body").notNull(),
  parameters: text("parameters").notNull().default("[]"),status: text("status").notNull(),
  providerId: text("provider_id"),errorCode: text("error_code"),bookingId: text("booking_id"),
  attempts: integer("attempts").notNull().default(0),leaseUntil: integer("lease_until"),claimToken: text("claim_token"),
  sendAt: integer("send_at").notNull(),createdAt: integer("created_at").notNull(),updatedAt: integer("updated_at").notNull(),
}, t => [index("idx_coaching_messages_thread").on(t.clientId,t.leadId,t.createdAt),index("idx_coaching_messages_due").on(t.status,t.sendAt),index("idx_coaching_provider").on(t.clientId,t.providerId)]);

// Public embed keys identify a site; they never authorize reading its data.
export const widgetSites = sqliteTable("widget_sites", {
  id: text("id").primaryKey(), clientId: text("client_id").notNull().references(() => clients.id),
  name: text("name").notNull(), origins: text("origins").notNull(), privacyUrl: text("privacy_url").notNull(),
  courses: text("courses").notNull(), color: text("color").notNull().default("#fa783c"),
  enabled: integer("enabled").notNull().default(1), retentionDays: integer("retention_days").notNull().default(90),
  createdAt: integer("created_at").notNull(), updatedAt: integer("updated_at").notNull(),
}, t => [index("idx_widget_sites_client").on(t.clientId)]);
export const widgetVisitors = sqliteTable("widget_visitors", {
  id: text("id").primaryKey(), siteId: text("site_id").notNull().references(() => widgetSites.id),
  leadId: text("lead_id"), consentVersion: text("consent_version").notNull(), consentAt: integer("consent_at").notNull(),
  revokedAt: integer("revoked_at"), origin: text("origin").notNull(), lastSeen: integer("last_seen").notNull(),
}, t => [index("idx_widget_visitors_site_seen").on(t.siteId,t.lastSeen)]);
export const widgetSessions = sqliteTable("widget_sessions", {
  id: text("id").primaryKey(), siteId: text("site_id").notNull().references(() => widgetSites.id),
  visitorId: text("visitor_id").notNull().references(() => widgetVisitors.id),
  startedAt: integer("started_at").notNull(), lastSeen: integer("last_seen").notNull(), expiresAt: integer("expires_at").notNull(),
  attribution: text("attribution").notNull(), device: text("device").notNull(),
}, t => [index("idx_widget_sessions_site_visitor").on(t.siteId,t.visitorId,t.startedAt),index("idx_widget_sessions_expiry").on(t.expiresAt)]);
export const widgetEvents = sqliteTable("widget_events", {
  id: text("id").primaryKey(), siteId: text("site_id").notNull().references(() => widgetSites.id),
  sessionId: text("session_id").notNull().references(() => widgetSessions.id,{onDelete:"cascade"}),
  visitorId: text("visitor_id").notNull().references(() => widgetVisitors.id),
  type: text("type").notNull(), path: text("path").notNull(), properties: text("properties").notNull(),
  occurredAt: integer("occurred_at").notNull(), receivedAt: integer("received_at").notNull(), expiresAt: integer("expires_at").notNull(),
  schemaVersion: integer("schema_version").notNull().default(1),
}, t => [index("idx_widget_events_site_time").on(t.siteId,t.occurredAt),index("idx_widget_events_journey").on(t.siteId,t.visitorId,t.occurredAt),index("idx_widget_events_expiry").on(t.expiresAt)]);
export const widgetSubmissions = sqliteTable("widget_submissions", {
  id: text("id").primaryKey(), siteId: text("site_id").notNull().references(() => widgetSites.id),
  leadId: text("lead_id").notNull(), visitorId: text("visitor_id"), payloadHash: text("payload_hash").notNull(),
  course: text("course").notNull(), origin: text("origin").notNull(), contactConsentAt: integer("contact_consent_at").notNull(),
  whatsappConsentAt: integer("whatsapp_consent_at"), consentVersion: text("consent_version").notNull(),
  consentText: text("consent_text").notNull(), createdAt: integer("created_at").notNull(),
}, t => [index("idx_widget_submissions_site_time").on(t.siteId,t.createdAt),index("idx_widget_submissions_visitor").on(t.siteId,t.visitorId)]);

// Host-bound Google login sessions; provider tokens are never persisted.
export const googleAuthFlows = sqliteTable("google_auth_flows", {
  id: text("id").primaryKey(), browserHash: text("browser_hash").notNull(),
  verifier: text("verifier").notNull(), nonce: text("nonce").notNull(),
  origin: text("origin").notNull(), returnPath: text("return_path").notNull(), expiresAt: integer("expires_at").notNull(),
}, t => [index("idx_google_flows_expiry").on(t.expiresAt)]);
export const googleAuthSessions = sqliteTable("google_auth_sessions", {
  id: text("id").primaryKey(), userId: text("user_id").notNull(), email: text("email").notNull(),
  fullName: text("full_name"), origin: text("origin").notNull(), createdAt: integer("created_at").notNull(), expiresAt: integer("expires_at").notNull(),
}, t => [index("idx_google_sessions_expiry").on(t.expiresAt)]);

export const voiceSettings = sqliteTable("voice_settings", {
  clientId:text("client_id").primaryKey().references(()=>clients.id),
  adminEnabled:integer("admin_enabled").notNull().default(0),clientEnabled:integer("client_enabled").notNull().default(0),
  testMode:integer("test_mode").notNull().default(1),
  businessName:text("business_name").notNull().default(""),
  businessContext:text("business_context").notNull().default(""),roleContext:text("role_context").notNull().default(""),
  language:text("language").notNull().default("Hindi"),dailyLimit:integer("daily_limit").notNull().default(20),
  startHour:integer("start_hour").notNull().default(10),endHour:integer("end_hour").notNull().default(18),
  maxAttempts:integer("max_attempts").notNull().default(2),revision:integer("revision").notNull().default(0),
  updatedAt:integer("updated_at").notNull(),updatedBy:text("updated_by").notNull(),
});
export const voiceCalls = sqliteTable("voice_calls", {
  id:text("id").primaryKey(),clientId:text("client_id").notNull().references(()=>clients.id),
  campaignId:text("campaign_id"),
  leadId:text("lead_id").notNull().references(()=>leads.id),phone:text("phone").notNull(),
  status:text("status").notNull().default("queued"),attempts:integer("attempts").notNull().default(0),
  nextAt:integer("next_at").notNull(),expiresAt:integer("expires_at").notNull(),
  activeAttemptId:text("active_attempt_id"),errorCode:text("error_code"),
  outcome:text("outcome"),summary:text("summary"),answers:text("answers"),
  createdAt:integer("created_at").notNull(),updatedAt:integer("updated_at").notNull(),
},t=>[uniqueIndex("idx_voice_calls_contact").on(t.clientId,t.phone),index("idx_voice_calls_due").on(t.status,t.nextAt),index("idx_voice_calls_client").on(t.clientId,t.createdAt)]);
export const voiceAttempts = sqliteTable("voice_attempts", {
  id:text("id").primaryKey(),clientId:text("client_id").notNull().references(()=>clients.id),callId:text("call_id").notNull().references(()=>voiceCalls.id),
  attemptNumber:integer("attempt_number").notNull(),providerId:text("provider_id"),
  tokenHash:text("token_hash").notNull(),status:text("status").notNull().default("dispatching"),
  contextSnapshot:text("context_snapshot").notNull(),settingsRevision:integer("settings_revision").notNull(),
  callerNumber:text("caller_number").notNull(),duration:integer("duration"),interactionId:text("interaction_id"),
  transcript:text("transcript"),resultHash:text("result_hash"),startedAt:integer("started_at").notNull(),finishedAt:integer("finished_at"),
},t=>[uniqueIndex("idx_voice_attempt_provider").on(t.providerId),uniqueIndex("idx_voice_attempt_number").on(t.callId,t.attemptNumber),index("idx_voice_attempt_client_time").on(t.clientId,t.startedAt)]);
export const voiceSuppression = sqliteTable("voice_suppression", {
  id:text("id").primaryKey(),clientId:text("client_id").notNull().references(()=>clients.id),phone:text("phone").notNull(),
  reason:text("reason").notNull(),createdAt:integer("created_at").notNull(),
},t=>[uniqueIndex("idx_voice_suppression_contact").on(t.clientId,t.phone)]);

export const voiceCampaigns = sqliteTable("voice_campaigns", {
  id:text("id").primaryKey(),clientId:text("client_id").notNull().references(()=>clients.id),
  name:text("name").notNull(),status:text("status").notNull().default("draft"),
  contentHash:text("content_hash").notNull(),createdBy:text("created_by").notNull(),
  createdAt:integer("created_at").notNull(),updatedAt:integer("updated_at").notNull(),
},t=>[index("idx_voice_campaigns_client").on(t.clientId,t.createdAt)]);
export const voiceCampaignContacts = sqliteTable("voice_campaign_contacts", {
  id:text("id").primaryKey(),campaignId:text("campaign_id").notNull().references(()=>voiceCampaigns.id),
  clientId:text("client_id").notNull().references(()=>clients.id),leadId:text("lead_id").notNull(),
  callId:text("call_id"),contactType:text("contact_type").notNull(),company:text("company").notNull().default(""),
  city:text("city").notNull().default(""),status:text("status").notNull(),reason:text("reason"),
},t=>[uniqueIndex("idx_voice_campaign_contact").on(t.campaignId,t.leadId)]);

// Aggregated first-party counters contain no visitor/session identifiers or contact data.
export const anonymousMetrics = sqliteTable("anonymous_metrics", {
  clientId:text("client_id").notNull().references(()=>clients.id),day:text("day").notNull(),
  event:text("event").notNull(),count:integer("count").notNull().default(0),
},t=>[uniqueIndex("idx_anonymous_metrics_day").on(t.clientId,t.day,t.event)]);
