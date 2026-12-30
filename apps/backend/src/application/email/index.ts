export { EmailConfigurationError } from './errors';
export { createEmailConsentServices, hashEmailConsentToken } from './consent-capabilities';
export type { EmailConsentRepository, EmailConsentRecord, EmailConsentPurpose } from './consent-capabilities';
export { readEmailPresentation, readEmailRuntimeConfig, UAT_RESEND_RECEIVING_SINK_EMAIL } from './config';
export type { EmailPresentation, EmailRuntimeBindingValues, EmailRuntimeConfig } from './config';
export { buildPaidOrderEmailPreviews } from './paid-order-email-previews';
export type { PaidOrderEmailPreview, PaidOrderEmailPreviewName } from './paid-order-email-previews';
export {
  composePaidOrderShippingEmail,
  sendPaidOrderEmailNotifications,
  sendPaidOrderOpsEmail,
  sendPaidOrderShopperEmail,
  sendPaidOrderShippingEmail,
} from './paid-order-email';
export {
  AVAILABILITY_ALERT_EMAIL_PURPOSE,
  buildAvailabilityAlertEmail,
  sendAvailabilityAlertEmail,
} from './availability-alert-email';
export type { AvailabilityAlertEmailInput } from './availability-alert-email';
export { buildPreorderEstimateEmail, sendPreorderEstimateEmail } from './preorder-estimate-email';
export type { PreorderEstimateEmailInput } from './preorder-estimate-email';
export { logNewsletterRegistrationOutcome, registerNewsletterContact } from './newsletter-registration';
export { routeTransactionalEmailRecipient } from './routing';
export {
  buildServicesInquiryEmail,
  createServicesInquiryEmailTags,
  SERVICES_INQUIRY_EMAIL_PURPOSE,
  SERVICES_INQUIRY_FIELD_LIMITS,
  SERVICES_INQUIRY_RECIPIENT_ALIAS_BY_SERVICE,
  SERVICES_INQUIRY_SERVICES,
  sendServicesInquiry,
  validateServicesInquiryInput,
} from './services-inquiry';
export type { ServicesInquiryInput, ServicesInquiryOutcomeLogger, ServicesInquiryService } from './services-inquiry';
export { sendTransactionalEmail } from './transactional-email';
export { sendWithdrawalEmail, withdrawalReceiptText, WITHDRAWAL_SUPPORT_EMAIL } from './withdrawal-email';
export type {
  EmailProviderOperationResult,
  EmailProviderGateway,
  ProviderEmailMessage,
  ProviderNewsletterContact,
} from './spi';
export type {
  EmailMessageContent,
  EmailShipEstimate,
  EmailOperationResult,
  EmailTag,
  NewsletterConsentSource,
  NewsletterContactRouting,
  NewsletterRegistrationResult,
  PaidOrderEmailAddress,
  PaidOrderEmailInput,
  PaidOrderEmailLineItem,
  PaidOrderEmailNotificationResult,
  PaidOrderEmailShopperContact,
  RegisterNewsletterContactCommand,
  RoutedEmailRecipient,
  TransactionalEmailCommand,
} from './types';
export type { EmailProviderSafeReason } from './errors';
