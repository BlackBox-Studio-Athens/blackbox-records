export type paths = {
    "/_emdash/api/blackbox/workspace": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** @description Read a record, a page of saved changes, or the To do overview. */
        get: operations["readStaffWorkspace"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/internal/": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["getInternalApiDiscovery"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/internal/analytics": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Read site visits, page views and their top breakdowns. */
        get: operations["readSiteAnalytics"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/internal/inventory": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["listInternalInventory"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/internal/items/setup": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Set up an item using a replayable operator command.
         * @description Requires verified operator Access, an Origin matching this API origin, and X-Blackbox-Request: 1. Reuse the same operationId and body when retrying.
         */
        post: operations["setupCatalogItem"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/internal/openapi.json": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["getInternalApiDescription"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/internal/order-withdrawals": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["listInternalOrderWithdrawals"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/internal/orders": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["listInternalOrders"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/internal/orders/checkout-sessions/{checkoutSessionId}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["getInternalOrderByCheckoutSession"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/internal/orders/checkout-sessions/{checkoutSessionId}/dispatch": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        /** @description Requires verified operator Access, an Origin matching this API origin, and X-Blackbox-Request: 1. */
        put: operations["setInternalOrderDispatch"];
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/internal/orders/checkout-sessions/{checkoutSessionId}/shipping-email/corrections": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** @description Saves corrected carrier facts and emails the shopper once. Requires verified operator Access, an Origin matching this API origin, and X-Blackbox-Request: 1. */
        post: operations["correctInternalOrderShipping"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/internal/orders/checkout-sessions/{checkoutSessionId}/shipping-email/preview": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** @description Renders the message without saving or sending it. Requires verified operator Access, an Origin matching this API origin, and X-Blackbox-Request: 1. */
        post: operations["previewInternalOrderShippingEmail"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/internal/orders/checkout-sessions/{checkoutSessionId}/shipping-emails": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["listInternalOrderShippingEmails"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/internal/orders/search": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["searchInternalOrders"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/internal/search-stats": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Read Google search totals and top queries. */
        get: operations["readSearchStats"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/internal/stats": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Read a filtered aggregate Staff report with daily coverage and comparison. */
        get: operations["readStaffStats"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/internal/store-stats": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Read started checkouts and paid order figures for two UTC periods. */
        get: operations["readStoreStats"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/internal/variants": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["searchInternalVariants"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/internal/variants/{variantId}/price": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Read the current item price and edit revision without provider writes. */
        get: operations["readCatalogPrice"];
        put?: never;
        /**
         * Change an item price using a replayable operator command.
         * @description Requires verified operator Access, an Origin matching this API origin, and X-Blackbox-Request: 1. Reuse the same operationId and body when retrying.
         */
        post: operations["changeCatalogPrice"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/internal/variants/{variantId}/price/initialize": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Set the first price on an existing withheld item without changing stock or publication. */
        post: operations["initializeCatalogPrice"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/internal/variants/{variantId}/publication": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Read linked content and any retained item publication. */
        get: operations["readCatalogItemPublication"];
        put?: never;
        /** Publish an item without changing its Price or opening stock. */
        post: operations["publishCatalogItem"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/internal/variants/{variantId}/publication/verify": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Verify and resolve a parked item publication against live state. */
        post: operations["verifyCatalogItemPublication"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/internal/variants/{variantId}/selling": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Read Selling readiness without catalog or provider writes. */
        get: operations["readCatalogSelling"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/internal/variants/{variantId}/stock": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["readVariantStock"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/internal/variants/{variantId}/stock/changes": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["recordStockChange"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/internal/variants/{variantId}/stock/counts": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["recordStockCount"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/internal/variants/{variantId}/stock/history": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["readVariantStockHistory"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/internal/variants/{variantId}/stock/low-stock-notice": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch: operations["setShowLowStock"];
        trace?: never;
    };
    "/api/internal/variants/{variantId}/stock/preorder": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch: operations["setStockPreorder"];
        trace?: never;
    };
    "/api/internal/variants/{variantId}/stock/zero-stock-state": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch: operations["setZeroStockState"];
        trace?: never;
    };
};
export type webhooks = Record<string, never>;
export type components = {
    schemas: {
        ApiAction: {
            href: string;
            /** @enum {string} */
            method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
            operationRef: string;
            parameters?: components["schemas"]["ApiActionParameters"];
            rel: string;
            type?: string;
        };
        ApiActionParameters: {
            body?: {
                [key: string]: unknown;
            };
            path?: {
                [key: string]: string | number | boolean | null;
            };
            query?: {
                [key: string]: string | number | boolean | null;
            };
        };
        ApiLink: {
            href: string;
            rel: string;
            type?: string;
        };
        BackendErrorResponse: components["schemas"]["ProblemDetails"] & {
            error: string;
        };
        CatalogItemPublicationVerifyRequest: {
            /** Format: uuid */
            operationId: string;
        };
        CatalogItemPublicationVerifyResult: {
            /** @enum {string} */
            outcome: "verified";
        } | {
            /** @enum {string} */
            difference: "website_not_live" | "revision_differs" | "catalog_withheld" | "catalog_differs" | "stripe_differs" | "stripe_unreachable" | "operation_changed";
            /** @enum {string} */
            outcome: "needs_review";
            /** @enum {string|null} */
            reason: "provider_outcome_unknown" | "identity_conflict" | "revision_conflict" | null;
        };
        CatalogItemPublishDetail: {
            actions?: components["schemas"]["ApiAction"][];
            /** @enum {string} */
            availability: "published" | "withheld" | "retired";
            cmsRevision: string;
            cmsSourceId: string;
            /** @enum {string} */
            collection: "releases" | "distro";
            expectedRevision: number;
            links?: components["schemas"]["ApiLink"][];
            /** @enum {string|null} */
            operationStatus?: "pending" | "completed" | "needs_review" | null;
            pending: {
                cmsRevision: string;
                /** @default false */
                confirmLivePublication: boolean;
                expectedRevision: number;
                /** Format: uuid */
                operationId: string;
                /** @default false */
                retryPublication: boolean;
                supersede?: {
                    /** Format: uuid */
                    operationId: string;
                };
            } | null;
            publicationStatus: null;
            requiresLiveConfirmation: boolean;
            startedAt: number | null;
            title: string;
        } | {
            actions?: components["schemas"]["ApiAction"][];
            /** @enum {string} */
            availability: "published" | "withheld" | "retired";
            cmsRevision: string;
            cmsSourceId: string;
            /** @enum {string} */
            collection: "releases" | "distro";
            expectedRevision: number;
            links?: components["schemas"]["ApiLink"][];
            /** @enum {string|null} */
            operationStatus?: "pending" | "completed" | "needs_review" | null;
            pending: {
                cmsRevision: string;
                /** @default false */
                confirmLivePublication: boolean;
                expectedRevision: number;
                /** Format: uuid */
                operationId: string;
                /** @default false */
                retryPublication: boolean;
                supersede?: {
                    /** Format: uuid */
                    operationId: string;
                };
            } | null;
            /** @enum {string} */
            publicationStatus: "pending" | "live";
            requiresLiveConfirmation: boolean;
            startedAt: number;
            title: string;
        } | {
            actions?: components["schemas"]["ApiAction"][];
            /** @enum {string} */
            availability: "published" | "withheld" | "retired";
            cmsRevision: string;
            cmsSourceId: string;
            /** @enum {string} */
            collection: "releases" | "distro";
            expectedRevision: number;
            failedAt: number | null;
            links?: components["schemas"]["ApiLink"][];
            /** @enum {string|null} */
            operationStatus?: "pending" | "completed" | "needs_review" | null;
            pending: {
                cmsRevision: string;
                /** @default false */
                confirmLivePublication: boolean;
                expectedRevision: number;
                /** Format: uuid */
                operationId: string;
                /** @default false */
                retryPublication: boolean;
                supersede?: {
                    /** Format: uuid */
                    operationId: string;
                };
            } | null;
            /** @enum {string} */
            publicationStatus: "failed";
            requiresLiveConfirmation: boolean;
            startedAt: number;
            title: string;
        };
        CatalogItemPublishResult: {
            actions?: components["schemas"]["ApiAction"][];
            links?: components["schemas"]["ApiLink"][];
            operationId: string;
            /** Format: uuid */
            publicationId?: string;
            /** @enum {string} */
            publicationStatus?: "pending" | "live" | "failed";
            /** @enum {string} */
            status: "pending" | "completed" | "needs_review";
            variantId: string;
        };
        CatalogItemSetupResult: {
            actions?: components["schemas"]["ApiAction"][];
            links?: components["schemas"]["ApiLink"][];
            operationId: string;
            /** @enum {string} */
            status: "pending" | "completed" | "needs_review";
            variantId: string;
        };
        CatalogPriceChangeResult: {
            actions?: components["schemas"]["ApiAction"][];
            links?: components["schemas"]["ApiLink"][];
            operationId: string;
            /** @enum {string} */
            status: "pending" | "completed" | "needs_review";
            variantId: string;
        };
        CatalogPriceDetail: {
            actions?: components["schemas"]["ApiAction"][];
            expectedRevision: number;
            links?: components["schemas"]["ApiLink"][];
            price: {
                amountMinor: number;
                /** @enum {string} */
                currencyCode: "EUR";
                /** @enum {string} */
                kind: "fixed";
            } | {
                /** @enum {string} */
                currencyCode: "EUR";
                /** @enum {string} */
                kind: "pay_what_you_want";
                maximumAmountMinor: number;
                minimumAmountMinor: number;
                presetAmountMinor: number;
            };
            requiresLiveConfirmation: boolean;
            variantId: string;
        };
        CatalogSellingDetail: {
            actions?: components["schemas"]["ApiAction"][];
            detail: components["schemas"]["CatalogPriceDetail"];
            links?: components["schemas"]["ApiLink"][];
            /** @enum {string} */
            state: "ready";
        } | {
            actions?: components["schemas"]["ApiAction"][];
            cmsRevision: string;
            cmsSourceId: string;
            expectedRevision: number;
            itemType: string | null;
            links?: components["schemas"]["ApiLink"][];
            /** @enum {string} */
            priceKind: "fixed" | "pay_what_you_want";
            requiresLiveConfirmation: boolean;
            /** @enum {string} */
            state: "setup_required";
            variantId: string;
        } | {
            /** @enum {string} */
            action: "details" | "resume" | "administrator" | "price_change" | "publication";
            actions?: components["schemas"]["ApiAction"][];
            links?: components["schemas"]["ApiLink"][];
            operationId?: string;
            pending: {
                cmsRevision: string;
                /** @default false */
                confirmLiveSetup: boolean;
                expectedRevision: number;
                itemType: string;
                operationId: string;
                price: {
                    amountMinor: number;
                    /** @enum {string} */
                    currencyCode: "EUR";
                    /** @enum {string} */
                    kind: "fixed";
                } | {
                    /** @enum {string} */
                    currencyCode: "EUR";
                    /** @enum {string} */
                    kind: "pay_what_you_want";
                    maximumAmountMinor: number;
                    minimumAmountMinor: number;
                    presetAmountMinor: number;
                };
            } | null;
            reason: string;
            /** @enum {string} */
            state: "blocked";
        };
        InternalApiDescription: {
            [key: string]: unknown;
        };
        InternalApiDiscovery: {
            links: components["schemas"]["ApiLink"][];
        };
        InternalCheckoutOrder: {
            acceptedDeliveryAmountMinor: number | null;
            /** @enum {string|null} */
            acceptedParcelTier: "small" | "medium" | "manual" | null;
            awaitingStock: boolean;
            /** Format: date-time */
            checkoutExpiresAt: string;
            checkoutSessionId: string | null;
            /** Format: date-time */
            createdAt: string;
            deliveries: {
                attemptCount: number;
                /** Format: date-time */
                createdAt: string;
                /** Format: date-time */
                deliveredAt: string | null;
                /** @enum {string} */
                kind: "shopper_confirmation" | "ops_fulfillment" | "newsletter_registration" | "shopper_shipping" | "shopper_shipping_correction";
                /** Format: date-time */
                needsReviewAt: string | null;
                /** Format: date-time */
                nextAttemptAt: string | null;
                safeReason: string | null;
                /** @enum {string} */
                status: "pending" | "delivered" | "needs_review";
                /** Format: date-time */
                updatedAt: string;
            }[];
            dispatch: {
                lockerUsed: {
                    lockerId: string;
                    name: string;
                } | null;
                parcelNumbers: string[];
                /** Format: date-time */
                shippedAt: string | null;
                shippingEmailSuppressed: boolean;
                /** Format: date-time */
                updatedAt: string | null;
                updatedBy: string | null;
            };
            fulfillment: {
                /** @enum {string} */
                kind: "unavailable";
            } | {
                /** @enum {string} */
                kind: "incomplete";
                /** @enum {string} */
                reason: "incomplete_paid_fulfillment";
            } | {
                amountTotalMinor: number;
                /** @enum {string} */
                currencyCode: "EUR";
                deliveryGrossMinor: number | null;
                deliveryVatMinor: number | null;
                /** @enum {string} */
                kind: "current";
                lines: {
                    displayName: string;
                    lineAmountMinor: number;
                    lineVatMinor: number | null;
                    optionLabel: string | null;
                    preorder: {
                        shipEstimate: {
                            /** @enum {string} */
                            kind: "month";
                            month: string;
                            /** @enum {string|null} */
                            part: "early" | "mid" | "late" | null;
                        } | {
                            date: string;
                            /** @enum {string} */
                            kind: "date";
                        } | null;
                        /** Format: date-time */
                        startedAt: string;
                    } | null;
                    quantity: number;
                    storeItemSlug: string;
                    taxRatePercent: number | null;
                    unitAmountMinor: number;
                    variantId: string;
                }[];
                merchandiseGrossMinor: number | null;
                newsletterConsent: {
                    /** @enum {boolean} */
                    optedIn: false;
                } | {
                    /** Format: date-time */
                    consentedAt: string;
                    copyVersion: string;
                    /** @enum {boolean} */
                    optedIn: true;
                };
                /** Format: date-time */
                paidAt: string;
                recipientName: string;
                shippingAddress: {
                    city: string;
                    /** @enum {string} */
                    country: "GR";
                    line1: string;
                    line2: string | null;
                    postalCode: string;
                    state: string | null;
                };
                shippingLocker: {
                    addressLine: string | null;
                    /** @enum {string} */
                    countryCode: "GR";
                    lockerId: string;
                    name: string;
                    postalCode: string | null;
                } | null;
                shopperContact: {
                    /** Format: email */
                    email: string;
                    phone: string | null;
                };
                totalVatMinor: number | null;
            };
            monetaryPolicyReference: string | null;
            /** Format: date-time */
            needsReviewAt: string | null;
            needsReviewReason: string | null;
            /** Format: date-time */
            notPaidAt: string | null;
            orderReference?: string;
            /** Format: date-time */
            paidAt: string | null;
            shippingLocker: {
                address_line: string | null;
                /** @enum {string} */
                country_code: "GR";
                locker_id: string;
                locker_name_or_label: string;
                postal_code: string | null;
            } | null;
            status: components["schemas"]["InternalOrderStatus"];
            /** Format: date-time */
            statusUpdatedAt: string;
            storeItemSlug: string;
            stripePaymentIntentId: string | null;
            /** @enum {string|null} */
            taxCollectionMode?: "STRIPE_AUTOMATIC_TAX" | "NO_TAX_COLLECTED" | null;
            /** Format: date-time */
            updatedAt: string;
            variantId: string;
        };
        InternalOrderDispatchChange: {
            expectedShipped: boolean;
            /** @enum {string} */
            lockerChangeReason?: "locker_full" | "other";
            lockerUsed?: {
                lockerId: string;
                name: string;
            };
            note?: string;
            parcelNumbers?: string[];
            /** @default true */
            sendShippingEmail: boolean;
            shipped: boolean;
        };
        /** @enum {string} */
        InternalOrderStatus: "pending_payment" | "paid" | "not_paid" | "needs_review";
        InternalShippingCorrection: {
            /** Format: date-time */
            expectedUpdatedAt: string;
            /** @enum {string} */
            lockerChangeReason?: "locker_full" | "other";
            lockerUsed?: {
                lockerId: string;
                name: string;
            };
            note?: string;
            parcelNumbers?: string[];
        };
        InternalShippingEmail: {
            /** Format: date-time */
            createdAt: string;
            createdBy: string;
            html: string;
            id: string;
            /** @enum {string} */
            kind: "shopper_shipping" | "shopper_shipping_correction";
            recipient: string;
            /** Format: date-time */
            sentAt: string | null;
            /** @enum {string} */
            status: "sent" | "pending" | "needs_review";
            subject: string;
        };
        InternalShippingEmailPreview: {
            html: string;
            recipient: string;
            subject: string;
        };
        InternalShippingEmailPreviewRequest: {
            correction: boolean;
            /** @enum {string} */
            lockerChangeReason?: "locker_full" | "other";
            lockerUsed?: {
                lockerId: string;
                name: string;
            };
            note?: string;
            parcelNumbers?: string[];
        };
        InternalStockChangeBody: {
            delta: number;
            notes?: string | null;
            /** @enum {string} */
            reason: "manual_adjustment" | "show_sale" | "delivery" | "gift" | "preorder";
        };
        InternalStockChangeEntry: {
            /** Format: email */
            actorEmail: string;
            id: string;
            notes: string | null;
            quantityDelta: number;
            reason: string;
            /** Format: date-time */
            recordedAt: string;
            /** @enum {string} */
            type: "change";
            variantId: string;
        };
        InternalStockCountBody: {
            countedQuantity: number;
            expectedRevision: number | null;
            notes?: string | null;
            onlineQuantity: number;
        };
        InternalStockCountEntry: {
            /** Format: email */
            actorEmail: string;
            countedQuantity: number;
            id: string;
            notes: string | null;
            onlineQuantity: number;
            owedQuantity: number | null;
            /** Format: date-time */
            recordedAt: string;
            /** @enum {string} */
            type: "count";
            variantId: string;
        };
        InternalStockDetail: components["schemas"]["InternalVariantSummary"] & {
            /** @description Shoppers waiting for an availability alert; a count only. */
            availabilityAlertCount: number;
            availableOnlineQuantity?: number;
            heldQuantity?: number;
            owedQuantity: number;
            stock: components["schemas"]["InternalStockState"];
        };
        InternalStockHistoryResponse: {
            actions?: components["schemas"]["ApiAction"][];
            entries: (components["schemas"]["InternalStockChangeEntry"] | components["schemas"]["InternalStockCountEntry"])[];
            links?: components["schemas"]["ApiLink"][];
            variantId: string;
        };
        InternalStockState: {
            /** @description Expected `YYYY-MM` month shown with Coming Soon or Repressing. */
            expectedMonth: string | null;
            onlineQuantity: number;
            preorder: {
                open: boolean;
                shipEstimate: {
                    /** @enum {string} */
                    kind: "month";
                    month: string;
                    /** @enum {string|null} */
                    part: "early" | "mid" | "late" | null;
                } | {
                    date: string;
                    /** @enum {string} */
                    kind: "date";
                };
                /** Format: date-time */
                startedAt: string;
            } | null;
            quantity: number;
            revision: number | null;
            showLowStock: boolean;
            /** Format: date-time */
            updatedAt: string | null;
            /**
             * @description What shoppers see once online stock runs out.
             * @enum {string}
             */
            zeroStockState: "coming_soon" | "repressing" | "sold_out";
        };
        InternalVariantSummary: {
            actions?: components["schemas"]["ApiAction"][];
            displayName?: string;
            itemType?: string | null;
            links?: components["schemas"]["ApiLink"][];
            onlineQuantity?: number | null;
            quantity?: number | null;
            sourceId: string;
            /** @enum {string} */
            sourceKind: "release" | "distro";
            storeItemSlug: string;
            variantId: string;
        };
        InventoryPage: {
            actions?: components["schemas"]["ApiAction"][];
            before: string;
            items: (components["schemas"]["InternalVariantSummary"] & {
                /** @enum {string} */
                availabilityState: "stocked" | "coming_soon" | "repressing" | "sold_out" | "unavailable";
                cmsSourceId: string | null;
                /** @enum {string} */
                websiteListing: "listed" | "not_listed" | "unknown";
            })[];
            links?: components["schemas"]["ApiLink"][];
            nextCursor?: string;
        };
        ProblemDetails: {
            code: string;
            detail: string;
            requestId?: string;
            status: number;
            title: string;
            type: string;
        };
        RecordedStockChangeResponse: {
            actions?: components["schemas"]["ApiAction"][];
            entry: components["schemas"]["InternalStockChangeEntry"];
            links?: components["schemas"]["ApiLink"][];
            stock: components["schemas"]["InternalStockState"];
            variantId: string;
        };
        RecordedStockCountResponse: {
            actions?: components["schemas"]["ApiAction"][];
            entry: components["schemas"]["InternalStockCountEntry"];
            links?: components["schemas"]["ApiLink"][];
            owedQuantity: number | null;
            shortfall: number | null;
            stock: components["schemas"]["InternalStockState"];
            variantId: string;
        };
        SearchStats: {
            /** Format: date-time */
            generatedAt: string | null;
            /** Format: date */
            latestDate: string | null;
            /** @enum {string} */
            range: "7d" | "30d";
            /** @enum {string} */
            status: "ok" | "not_configured";
            topQueries: {
                clicks: number;
                impressions: number;
                position: number;
                query: string;
            }[];
            totals: {
                clicks: number;
                impressions: number;
                position: number | null;
            };
        };
        SetShowLowStockBody: {
            expectedRevision: number | null;
            showLowStock: boolean;
        };
        SetStockPreorderBody: {
            expectedRevision: number | null;
            shipEstimate: {
                /** @enum {string} */
                kind: "month";
                month: string;
                /** @enum {string|null} */
                part: "early" | "mid" | "late" | null;
            } | {
                date: string;
                /** @enum {string} */
                kind: "date";
            } | null;
        };
        SetZeroStockStateBody: {
            /** @description A `YYYY-MM` month that has not passed, or null. Sold Out always clears it. */
            expectedMonth: string | null;
            expectedRevision: number | null;
            /** @enum {string} */
            zeroStockState: "coming_soon" | "repressing" | "sold_out";
        };
        SiteAnalytics: {
            daily: {
                /** Format: date */
                date: string;
                pageViews: number;
                visits: number;
            }[];
            deviceTypes: {
                deviceType: string;
                pageViews: number;
                visits: number;
            }[];
            /** Format: date-time */
            generatedAt: string | null;
            /** @enum {string} */
            range: "7d" | "30d";
            /** @enum {string} */
            status: "ok" | "not_configured";
            topCountries: {
                country: string;
                pageViews: number;
                visits: number;
            }[];
            topPaths: {
                pageViews: number;
                path: string;
                visits: number;
            }[];
            topReferrers: {
                host: string;
                pageViews: number;
                visits: number;
            }[];
        };
        StaffRecentlyDoneItem: {
            /** @enum {string} */
            action: "publish" | "withdraw";
            entryCount: number;
            /** Format: date-time */
            finishedAt: string;
            /** @enum {string} */
            kind: "website_publication";
        } | {
            entry: {
                collection: string;
                entryId: string;
                title: string;
            };
            /** Format: date-time */
            finishedAt: string;
            /** @enum {string} */
            kind: "check_resolved";
            /** @enum {string} */
            outcome: "published" | "verified" | "published_again" | "website_confirmed";
        } | {
            /** Format: date-time */
            finishedAt: string;
            /** @enum {string} */
            kind: "orders_shipped";
            orderCount: number;
            /** @enum {string} */
            shippingEmail: "delivered" | "partly_delivered" | "not_delivered";
        };
        StaffRecordResponse: {
            data: {
                artistTitle: {
                    /** @enum {string} */
                    kind: "ready";
                    value: string | null;
                } | {
                    /** @enum {string} */
                    kind: "unavailable";
                };
                catalogNumbers: {
                    /** @enum {string} */
                    kind: "ready";
                    value: {
                        items: {
                            catalogNumber: string;
                            releaseId: string;
                            slug: string;
                            /** @enum {string} */
                            status: "draft" | "published";
                            title: string;
                        }[];
                        nextFreeNumber: string;
                    } | null;
                } | {
                    /** @enum {string} */
                    kind: "unavailable";
                };
                commerce: {
                    publication: {
                        /** @enum {string} */
                        kind: "ready";
                        value: {
                            [key: string]: unknown;
                        } & components["schemas"]["CatalogItemPublishDetail"];
                    } | {
                        /** @enum {string} */
                        kind: "unavailable";
                    };
                    selling: {
                        /** @enum {string} */
                        kind: "ready";
                        value: {
                            [key: string]: unknown;
                        } & components["schemas"]["CatalogSellingDetail"];
                    } | {
                        /** @enum {string} */
                        kind: "unavailable";
                    };
                    stock: {
                        /** @enum {string} */
                        kind: "ready";
                        value: {
                            [key: string]: unknown;
                        } & components["schemas"]["InternalStockDetail"];
                    } | {
                        /** @enum {string} */
                        kind: "unavailable";
                    };
                    variantId: string;
                } | null;
                coverMedia: {
                    /** @enum {string} */
                    kind: "ready";
                    value: {
                        alt: string | null;
                        filename: string;
                        height?: number;
                        id: string;
                        storageKey: string;
                        width?: number;
                    } | null;
                } | {
                    /** @enum {string} */
                    kind: "unavailable";
                };
                entryChanges: {
                    /** @enum {string} */
                    kind: "ready";
                    value: {
                        /** @enum {string} */
                        kind: "draft";
                        priceDraft: boolean;
                    } | {
                        changedFields: string[];
                        /** @enum {string} */
                        kind: "published";
                        priceDraft: boolean;
                    };
                } | {
                    /** @enum {string} */
                    kind: "unavailable";
                };
                /** @enum {boolean} */
                priceDraftsUnavailable?: true;
                publicationSummary: {
                    /** @enum {string} */
                    kind: "ready";
                    value: {
                        completedAt?: number;
                        failureReason?: string;
                        /** Format: uuid */
                        id: string;
                        requestedAt: number;
                        stage?: string;
                        /** @enum {string} */
                        status: "pending" | "live" | "failed";
                    } | null;
                } | {
                    /** @enum {string} */
                    kind: "unavailable";
                };
                record: {
                    _rev: string;
                    item: {
                        data: {
                            [key: string]: unknown;
                        };
                        draftRevisionId: string | null;
                        id: string;
                        liveRevisionId: string | null;
                        slug: string | null;
                    } & {
                        [key: string]: unknown;
                    };
                } & {
                    [key: string]: unknown;
                };
                reviewCount: {
                    /** @enum {string} */
                    kind: "ready";
                    value: {
                        count: number;
                        /** @enum {boolean} */
                        total: true;
                    } | {
                        atLeast: number;
                        /** @enum {boolean} */
                        total: false;
                    };
                } | {
                    /** @enum {string} */
                    kind: "unavailable";
                };
                workspace: {
                    acceptedData: {
                        [key: string]: unknown;
                    } | null;
                    acceptedRevisionId: string | null;
                    artistTitle: string | null;
                    /** @enum {string} */
                    collection: "releases" | "distro";
                    data: {
                        [key: string]: unknown;
                    };
                    draftRevisionId: string | null;
                    id: string;
                    liveRevisionId: string | null;
                    priceDraft?: {
                        [key: string]: unknown;
                    } | null;
                    /** @enum {string} */
                    publicationState: "draft" | "pending" | "published" | "changes";
                    selling: ({
                        amountMinor: number | null;
                        catalogAvailability: string;
                        currencyCode: string | null;
                        freshUntil: string | null;
                        itemType: string | null;
                        onlineQuantity: number | null;
                        preorderOpen: boolean;
                        quantity: number | null;
                        storeItemSlug: string;
                        variantId: string;
                    } & {
                        [key: string]: unknown;
                    }) | null;
                    slug: string | null;
                } & {
                    [key: string]: unknown;
                };
            };
            /** @enum {boolean} */
            success: true;
        };
        StaffReviewChangesResponse: {
            data: {
                items: ({
                    acceptedData?: {
                        [key: string]: unknown;
                    } | null;
                    acceptedRevisionId: string | null;
                    artistTitle: string | null;
                    collection: string;
                    data: {
                        [key: string]: unknown;
                    };
                    draftRevisionId: string | null;
                    id: string;
                    liveRevisionId: string | null;
                    priceDraft?: {
                        [key: string]: unknown;
                    } | null;
                    /** @enum {string} */
                    publicationState: "draft" | "pending" | "published" | "changes";
                    selling: ({
                        amountMinor: number | null;
                        catalogAvailability: string;
                        currencyCode: string | null;
                        freshUntil: string | null;
                        itemType: string | null;
                        onlineQuantity: number | null;
                        preorderOpen: boolean;
                        quantity: number | null;
                        storeItemSlug: string;
                        variantId: string;
                    } & {
                        [key: string]: unknown;
                    }) | null;
                    sellingDetail?: {
                        /** @enum {string} */
                        kind: "ready";
                        value: {
                            [key: string]: unknown;
                        } & components["schemas"]["CatalogSellingDetail"];
                    } | {
                        /** @enum {string} */
                        kind: "unavailable";
                    };
                    slug: string | null;
                } & {
                    [key: string]: unknown;
                })[];
                nextCursor?: string;
                /** @enum {boolean} */
                priceDraftsUnavailable?: true;
            };
            /** @enum {boolean} */
            success: true;
        };
        StaffStatsReport: {
            breakdowns: {
                /** @enum {string} */
                dimension: "page" | "referrer" | "country" | "device" | "item" | "format" | "query";
                rows: {
                    label: string;
                    metrics: {
                        [key: string]: number | null;
                    };
                    value: string;
                }[];
            }[];
            complete: boolean;
            daily: {
                available: boolean;
                /** Format: date */
                date: string;
                metrics: {
                    [key: string]: number | null;
                };
            }[];
            fields: {
                /** @enum {string} */
                key: "page" | "referrer" | "country" | "device" | "item" | "format" | "query";
                label: string;
                options: {
                    label: string;
                    value: string;
                }[];
            }[];
            /** Format: date-time */
            generatedAt: string | null;
            /** Format: date */
            latestDate: string | null;
            /** @enum {string|null} */
            moneyBasis: "paid_total" | "merchandise" | null;
            notes: string[];
            period: {
                /** Format: date */
                end: string;
                /** Format: date */
                previousEnd: string;
                /** Format: date */
                previousStart: string;
                /** Format: date */
                start: string;
            };
            previous: {
                [key: string]: number | null;
            } | null;
            /** @enum {string} */
            range: "today" | "yesterday" | "7d" | "30d" | "90d" | "month" | "12m" | "custom";
            /** @enum {string} */
            source: "visits" | "store" | "search";
            /** @enum {string} */
            status: "ok" | "not_configured";
            timezone: string;
            totals: {
                [key: string]: number | null;
            };
        };
        StaffTodoCheck: {
            collection: string;
            entryId: string;
            /** @enum {string} */
            kind: "website";
            /** Format: uuid */
            publicationId: string;
            /** @enum {string} */
            status: "pending" | "failed";
            title: string;
        } | {
            /** @enum {string} */
            collection: "releases" | "distro";
            entryId: string;
            /** @enum {string} */
            kind: "item";
            /** Format: uuid */
            operationId?: string;
            /** @enum {string} */
            reason?: "provider_outcome_unknown" | "identity_conflict" | "revision_conflict";
            /** @enum {string} */
            status: "pending" | "failed" | "needs_review";
            title: string;
            variantId: string;
        };
        StaffTodoResponse: {
            changes: {
                /** @enum {string} */
                kind: "ready";
                value: {
                    count: {
                        count: number;
                        /** @enum {boolean} */
                        total: true;
                    } | {
                        atLeast: number;
                        /** @enum {boolean} */
                        total: false;
                    };
                    firstEntries: {
                        collection: string;
                        entryId: string;
                        title: string;
                    }[];
                };
            } | {
                /** @enum {string} */
                kind: "unavailable";
            };
            checks: {
                /** @enum {string} */
                kind: "ready";
                value: {
                    entries: components["schemas"]["StaffTodoCheck"][];
                    /** @enum {string} */
                    kind: "complete" | "partial";
                };
            } | {
                /** @enum {string} */
                kind: "unavailable";
            };
            orders: {
                /** @enum {string} */
                kind: "ready";
                value: {
                    needsReview: {
                        count: number;
                        /** @enum {boolean} */
                        total: true;
                    } | {
                        atLeast: number;
                        /** @enum {boolean} */
                        total: false;
                    };
                    toShip: {
                        /** @enum {string} */
                        kind: "empty";
                    } | {
                        /** @enum {string} */
                        kind: "unconfirmed";
                    } | {
                        count: {
                            count: number;
                            /** @enum {boolean} */
                            total: true;
                        } | {
                            atLeast: number;
                            /** @enum {boolean} */
                            total: false;
                        };
                        /** @enum {string} */
                        kind: "ready";
                        oldest: {
                            /** @enum {string} */
                            kind: "known";
                            /** Format: date-time */
                            paidAt: string;
                        } | {
                            /** @enum {string} */
                            kind: "unknown";
                        };
                    };
                    waitingForStock: {
                        count: number;
                        /** @enum {boolean} */
                        total: true;
                    } | {
                        atLeast: number;
                        /** @enum {boolean} */
                        total: false;
                    };
                };
            } | {
                /** @enum {string} */
                kind: "unavailable";
            };
            recentlyDone: {
                /** @enum {string} */
                kind: "ready";
                value: components["schemas"]["StaffRecentlyDoneItem"][];
            } | {
                /** @enum {string} */
                kind: "unavailable";
            };
        };
        StoreStats: {
            /** @enum {string} */
            currencyCode: "EUR";
            current: {
                checkoutsStarted: number;
                deliveryMinor: number;
                itemsSold: number;
                paidOrders: number;
                paidTotalMinor: number;
            };
            /** Format: date-time */
            generatedAt: string;
            previous: {
                checkoutsStarted: number;
                deliveryMinor: number;
                itemsSold: number;
                paidOrders: number;
                paidTotalMinor: number;
            };
            /** @enum {string} */
            range: "7d" | "30d";
        };
    };
    responses: never;
    parameters: never;
    requestBodies: never;
    headers: never;
    pathItems: never;
};
export type $defs = Record<string, never>;
export interface operations {
    readStaffWorkspace: {
        parameters: {
            query: {
                /** @description Required for a record read. Use releases or distro. */
                collection?: string;
                cursor?: string;
                /** @description Required for a record read. */
                id?: string;
                /** @description Review changes returns at most 25 rows. */
                limit?: number;
                q?: string;
                scope?: "all" | "website" | "catalog";
                view: "record" | "changes" | "todo";
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Record detail, a page of Review changes, or the To do overview. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["StaffRecordResponse"] | components["schemas"]["StaffReviewChangesResponse"] | components["schemas"]["StaffTodoResponse"];
                };
            };
            /** @description Invalid record selection. */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description Staff access required. */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description Record unavailable. */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description Workspace unavailable. */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    getInternalApiDiscovery: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Protected operator API navigation and description links. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["InternalApiDiscovery"];
                };
            };
            /** @description Operator authentication failed. */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["BackendErrorResponse"];
                };
            };
            /** @description Operator authentication is temporarily unavailable. */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["BackendErrorResponse"];
                };
            };
        };
    };
    readSiteAnalytics: {
        parameters: {
            query: {
                range: "7d" | "30d";
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Analytics snapshot or not configured. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["SiteAnalytics"];
                };
            };
            /** @description Range must be 7d or 30d. */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["BackendErrorResponse"];
                };
            };
            /** @description Operator authentication failed. */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["BackendErrorResponse"];
                };
            };
            /** @description Analytics or operator authentication is temporarily unavailable. */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["BackendErrorResponse"];
                };
            };
        };
    };
    listInternalInventory: {
        parameters: {
            query?: {
                area?: "all" | "release" | "distro" | "merch";
                before?: string;
                cursor?: string;
                format?: string;
                limit?: number;
                q?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description A bounded inventory page. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["InventoryPage"];
                };
            };
            /** @description Operator authentication failed. */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["BackendErrorResponse"];
                };
            };
            /** @description Operator authentication is temporarily unavailable. */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["BackendErrorResponse"];
                };
            };
        };
    };
    setupCatalogItem: {
        parameters: {
            query?: never;
            header?: {
                origin?: string;
                "x-blackbox-request"?: string;
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    /** @default false */
                    confirmLiveSetup?: boolean;
                    /** @default null */
                    expectedMonth?: string | null;
                    /** @enum {string} */
                    itemType: "Vinyl 12-inch" | "Vinyl 10-inch" | "Vinyl 7-inch" | "CDs" | "Clothes" | "Tapes" | "Other";
                    /** @default 0 */
                    openingQuantity?: number;
                    operationId: string;
                    price: {
                        amountMinor: number;
                        /** @enum {string} */
                        currencyCode: "EUR";
                        /** @enum {string} */
                        kind: "fixed";
                    } | {
                        /** @enum {string} */
                        currencyCode: "EUR";
                        /** @enum {string} */
                        kind: "pay_what_you_want";
                        maximumAmountMinor: number;
                        minimumAmountMinor: number;
                        presetAmountMinor: number;
                    };
                    source: {
                        id: string;
                        /** @enum {string} */
                        mode: "existing";
                        /** @enum {string} */
                        sourceKind: "release" | "distro";
                    } | {
                        data: {
                            [key: string]: unknown;
                        };
                        /** @enum {string} */
                        mode: "create";
                        slug: string;
                        /** @enum {string} */
                        sourceKind: "release" | "distro";
                    };
                    storeItemSlug: string;
                    /**
                     * @default sold_out
                     * @enum {string}
                     */
                    zeroStockState?: "coming_soon" | "repressing" | "sold_out";
                };
            };
        };
        responses: {
            /** @description Retained operation status. Retry pending operations with identical input and operation identity. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["CatalogItemSetupResult"];
                };
            };
            /** @description Invalid request. */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["BackendErrorResponse"];
                };
            };
            /** @description Operator authentication failed. */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["BackendErrorResponse"];
                };
            };
            /** @description Same-origin operator request required. */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["BackendErrorResponse"];
                };
            };
            /** @description Operation input or catalog revision conflicts, or live confirmation is missing. */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["BackendErrorResponse"];
                };
            };
            /** @description Operator authentication or item setup is temporarily unavailable. */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["BackendErrorResponse"];
                };
            };
        };
    };
    getInternalApiDescription: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Protected internal OpenAPI 3.1 description. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["InternalApiDescription"];
                };
            };
            /** @description Operator authentication failed. */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["BackendErrorResponse"];
                };
            };
            /** @description Operator authentication is temporarily unavailable. */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["BackendErrorResponse"];
                };
            };
        };
    };
    listInternalOrderWithdrawals: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Recent withdrawal support records and delivery state. No payment or stock mutation. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        contract: string;
                        deliveries: {
                            attemptCount: number;
                            kind: string;
                            safeReason: string | null;
                            status: string;
                        }[];
                        email: string;
                        id: string;
                        name: string;
                        submittedAt: string;
                    }[];
                };
            };
            /** @description Operator authentication failed. */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["BackendErrorResponse"];
                };
            };
            /** @description Operator authentication is temporarily unavailable. */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["BackendErrorResponse"];
                };
            };
        };
    };
    listInternalOrders: {
        parameters: {
            query?: {
                limit?: number;
                status?: components["schemas"]["InternalOrderStatus"];
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Recent checkout orders for protected operator reconciliation. */
            200: {
                headers: {
                    /** @description RFC 8288 relationships for this response. */
                    Link?: string;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["InternalCheckoutOrder"][];
                };
            };
            /** @description Operator authentication failed. */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["BackendErrorResponse"];
                };
            };
            /** @description Operator authentication is temporarily unavailable. */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["BackendErrorResponse"];
                };
            };
        };
    };
    getInternalOrderByCheckoutSession: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                checkoutSessionId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Checkout order state for one checkout session. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["InternalCheckoutOrder"];
                };
            };
            /** @description Operator authentication failed. */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["BackendErrorResponse"];
                };
            };
            /** @description Checkout order not found. */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["BackendErrorResponse"];
                };
            };
            /** @description Operator authentication is temporarily unavailable. */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["BackendErrorResponse"];
                };
            };
        };
    };
    setInternalOrderDispatch: {
        parameters: {
            query?: never;
            header?: {
                origin?: string;
                "x-blackbox-request"?: string;
            };
            path: {
                checkoutSessionId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["InternalOrderDispatchChange"];
            };
        };
        responses: {
            /** @description The order with its recorded dispatch mark. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["InternalCheckoutOrder"];
                };
            };
            /** @description Operator authentication failed. */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["BackendErrorResponse"];
                };
            };
            /** @description Same-origin operator request required. */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["BackendErrorResponse"];
                };
            };
            /** @description Checkout order not found. */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["BackendErrorResponse"];
                };
            };
            /** @description The order is not a complete paid order, or another operator changed its dispatch mark. */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["BackendErrorResponse"];
                };
            };
            /** @description Operator authentication is temporarily unavailable. */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["BackendErrorResponse"];
                };
            };
        };
    };
    correctInternalOrderShipping: {
        parameters: {
            query?: never;
            header?: {
                origin?: string;
                "x-blackbox-request"?: string;
            };
            path: {
                checkoutSessionId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["InternalShippingCorrection"];
            };
        };
        responses: {
            /** @description The order with its corrected dispatch record. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["InternalCheckoutOrder"];
                };
            };
            /** @description The correction changes nothing. */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["BackendErrorResponse"];
                };
            };
            /** @description Operator authentication failed. */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["BackendErrorResponse"];
                };
            };
            /** @description Same-origin operator request required. */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["BackendErrorResponse"];
                };
            };
            /** @description Checkout order not found. */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["BackendErrorResponse"];
                };
            };
            /** @description No sent shipping email to correct, or the dispatch record changed. */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["BackendErrorResponse"];
                };
            };
            /** @description Operator authentication is temporarily unavailable. */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["BackendErrorResponse"];
                };
            };
        };
    };
    previewInternalOrderShippingEmail: {
        parameters: {
            query?: never;
            header?: {
                origin?: string;
                "x-blackbox-request"?: string;
            };
            path: {
                checkoutSessionId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["InternalShippingEmailPreviewRequest"];
            };
        };
        responses: {
            /** @description The exact message the shopper would get. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["InternalShippingEmailPreview"];
                };
            };
            /** @description Operator authentication failed. */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["BackendErrorResponse"];
                };
            };
            /** @description Same-origin operator request required. */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["BackendErrorResponse"];
                };
            };
            /** @description Checkout order not found. */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["BackendErrorResponse"];
                };
            };
            /** @description The order has no shipping email to prepare or correct. */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["BackendErrorResponse"];
                };
            };
            /** @description Operator authentication is temporarily unavailable. */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["BackendErrorResponse"];
                };
            };
        };
    };
    listInternalOrderShippingEmails: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                checkoutSessionId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Saved copies of the shipping email and its corrections, oldest first. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["InternalShippingEmail"][];
                };
            };
            /** @description Operator authentication failed. */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["BackendErrorResponse"];
                };
            };
            /** @description Checkout order not found. */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["BackendErrorResponse"];
                };
            };
            /** @description Operator authentication is temporarily unavailable. */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["BackendErrorResponse"];
                };
            };
        };
    };
    searchInternalOrders: {
        parameters: {
            query?: {
                awaitingStock?: "true";
                cursor?: string;
                dispatch?: "not_shipped";
                limit?: number;
                notification?: "pending" | "needs_review";
                q?: string;
                status?: components["schemas"]["InternalOrderStatus"];
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Search all protected orders with stable pagination. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        items: components["schemas"]["InternalCheckoutOrder"][];
                        nextCursor: string | null;
                    };
                };
            };
            /** @description Invalid search cursor. */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["BackendErrorResponse"];
                };
            };
            /** @description Operator authentication failed. */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["BackendErrorResponse"];
                };
            };
            /** @description Operator authentication is temporarily unavailable. */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["BackendErrorResponse"];
                };
            };
        };
    };
    readSearchStats: {
        parameters: {
            query: {
                range: "7d" | "30d";
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Search snapshot or not configured. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["SearchStats"];
                };
            };
            /** @description Range must be 7d or 30d. */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["BackendErrorResponse"];
                };
            };
            /** @description Operator authentication failed. */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["BackendErrorResponse"];
                };
            };
            /** @description Search figures or operator authentication are temporarily unavailable. */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["BackendErrorResponse"];
                };
            };
        };
    };
    readStaffStats: {
        parameters: {
            query: {
                compare?: "true" | "false";
                country?: string;
                device?: string;
                end?: string;
                format?: string;
                item?: string;
                page?: string;
                query?: string;
                range: "today" | "yesterday" | "7d" | "30d" | "90d" | "month" | "12m" | "custom";
                referrer?: string;
                source: "visits" | "store" | "search";
                start?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Aggregate report or provider setup state. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["StaffStatsReport"];
                };
            };
            /** @description Invalid dates or filters. */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["BackendErrorResponse"];
                };
            };
            /** @description Operator authentication failed. */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["BackendErrorResponse"];
                };
            };
            /** @description The report is temporarily unavailable. */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["BackendErrorResponse"];
                };
            };
        };
    };
    readStoreStats: {
        parameters: {
            query: {
                range: "7d" | "30d";
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Authoritative store figures. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["StoreStats"];
                };
            };
            /** @description Range must be 7d or 30d. */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["BackendErrorResponse"];
                };
            };
            /** @description Operator authentication failed. */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["BackendErrorResponse"];
                };
            };
            /** @description Store figures or operator authentication are temporarily unavailable. */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["BackendErrorResponse"];
                };
            };
        };
    };
    searchInternalVariants: {
        parameters: {
            query?: {
                limit?: number;
                q?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Search variants for internal stock operations. */
            200: {
                headers: {
                    /** @description RFC 8288 relationships for this response. */
                    Link?: string;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["InternalVariantSummary"][];
                };
            };
            /** @description Operator authentication failed. */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["BackendErrorResponse"];
                };
            };
            /** @description Operator authentication is temporarily unavailable. */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["BackendErrorResponse"];
                };
            };
        };
    };
    readCatalogPrice: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                variantId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Current price. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["CatalogPriceDetail"];
                };
            };
            /** @description Operator authentication failed. */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["BackendErrorResponse"];
                };
            };
            /** @description Item setup or price requires reconciliation. */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["BackendErrorResponse"];
                };
            };
            /** @description Price is temporarily unavailable. */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["BackendErrorResponse"];
                };
            };
        };
    };
    changeCatalogPrice: {
        parameters: {
            query?: never;
            header?: {
                origin?: string;
                "x-blackbox-request"?: string;
            };
            path: {
                variantId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    /** @default false */
                    confirmLivePriceChange?: boolean;
                    expectedRevision: number;
                    operationId: string;
                    price: {
                        amountMinor: number;
                        /** @enum {string} */
                        currencyCode: "EUR";
                        /** @enum {string} */
                        kind: "fixed";
                    } | {
                        /** @enum {string} */
                        currencyCode: "EUR";
                        /** @enum {string} */
                        kind: "pay_what_you_want";
                        maximumAmountMinor: number;
                        minimumAmountMinor: number;
                        presetAmountMinor: number;
                    };
                };
            };
        };
        responses: {
            /** @description Retained operation status. Retry pending operations with identical input and operation identity. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["CatalogPriceChangeResult"];
                };
            };
            /** @description Invalid request. */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["BackendErrorResponse"];
                };
            };
            /** @description Operator authentication failed. */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["BackendErrorResponse"];
                };
            };
            /** @description Same-origin operator request required. */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["BackendErrorResponse"];
                };
            };
            /** @description Operation input or catalog revision conflicts, or live confirmation is missing. */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["BackendErrorResponse"];
                };
            };
            /** @description Operator authentication or price processing is temporarily unavailable. */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["BackendErrorResponse"];
                };
            };
        };
    };
    initializeCatalogPrice: {
        parameters: {
            query?: never;
            header?: {
                origin?: string;
                "x-blackbox-request"?: string;
            };
            path: {
                variantId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    cmsRevision: string;
                    /** @default false */
                    confirmLiveSetup?: boolean;
                    expectedRevision: number;
                    itemType: string;
                    operationId: string;
                    price: {
                        amountMinor: number;
                        /** @enum {string} */
                        currencyCode: "EUR";
                        /** @enum {string} */
                        kind: "fixed";
                    } | {
                        /** @enum {string} */
                        currencyCode: "EUR";
                        /** @enum {string} */
                        kind: "pay_what_you_want";
                        maximumAmountMinor: number;
                        minimumAmountMinor: number;
                        presetAmountMinor: number;
                    };
                };
            };
        };
        responses: {
            /** @description Retained initial price operation status. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["CatalogPriceChangeResult"];
                };
            };
            /** @description Invalid request. */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["BackendErrorResponse"];
                };
            };
            /** @description Operator authentication failed. */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["BackendErrorResponse"];
                };
            };
            /** @description Same-origin operator request required. */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["BackendErrorResponse"];
                };
            };
            /** @description Item not found. */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["BackendErrorResponse"];
                };
            };
            /** @description Reviewed input or catalog state conflicts. */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["BackendErrorResponse"];
                };
            };
            /** @description Selling is temporarily unavailable. Retry retained work with the same operation identity. */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["BackendErrorResponse"];
                };
            };
        };
    };
    readCatalogItemPublication: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                variantId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Publication detail. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["CatalogItemPublishDetail"];
                };
            };
            /** @description Invalid request. */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["BackendErrorResponse"];
                };
            };
            /** @description Operator authentication failed. */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["BackendErrorResponse"];
                };
            };
            /** @description Same-origin operator request required. */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["BackendErrorResponse"];
                };
            };
            /** @description Item or content requires review. */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["BackendErrorResponse"];
                };
            };
            /** @description Publication unavailable. Retry the retained operation. */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["BackendErrorResponse"];
                };
            };
        };
    };
    publishCatalogItem: {
        parameters: {
            query?: never;
            header?: {
                origin?: string;
                "x-blackbox-request"?: string;
            };
            path: {
                variantId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    cmsRevision: string;
                    /** @default false */
                    confirmLivePublication?: boolean;
                    expectedRevision: number;
                    /** Format: uuid */
                    operationId: string;
                    /** @default false */
                    retryPublication?: boolean;
                    supersede?: {
                        /** Format: uuid */
                        operationId: string;
                    };
                };
            };
        };
        responses: {
            /** @description Retained publication status. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["CatalogItemPublishResult"];
                };
            };
            /** @description Invalid request. */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["BackendErrorResponse"];
                };
            };
            /** @description Operator authentication failed. */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["BackendErrorResponse"];
                };
            };
            /** @description Same-origin operator request required. */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["BackendErrorResponse"];
                };
            };
            /** @description Item or content requires review. */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["BackendErrorResponse"];
                };
            };
            /** @description Publication unavailable. Retry the retained operation. */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["BackendErrorResponse"];
                };
            };
        };
    };
    verifyCatalogItemPublication: {
        parameters: {
            query?: never;
            header?: {
                origin?: string;
                "x-blackbox-request"?: string;
            };
            path: {
                variantId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["CatalogItemPublicationVerifyRequest"];
            };
        };
        responses: {
            /** @description Verification outcome. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["CatalogItemPublicationVerifyResult"];
                };
            };
            /** @description Invalid request. */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["BackendErrorResponse"];
                };
            };
            /** @description Operator authentication failed. */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["BackendErrorResponse"];
                };
            };
            /** @description Same-origin operator request required. */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["BackendErrorResponse"];
                };
            };
            /** @description Item or content requires review. */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["BackendErrorResponse"];
                };
            };
            /** @description Publication unavailable. Retry the retained operation. */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["BackendErrorResponse"];
                };
            };
        };
    };
    readCatalogSelling: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                variantId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Selected item Selling readiness. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["CatalogSellingDetail"];
                };
            };
            /** @description Invalid request. */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["BackendErrorResponse"];
                };
            };
            /** @description Operator authentication failed. */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["BackendErrorResponse"];
                };
            };
            /** @description Item not found. */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["BackendErrorResponse"];
                };
            };
            /** @description Reviewed input or catalog state conflicts. */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["BackendErrorResponse"];
                };
            };
            /** @description Selling is temporarily unavailable. Retry retained work with the same operation identity. */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["BackendErrorResponse"];
                };
            };
        };
    };
    readVariantStock: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                variantId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Current stock for a variant. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["InternalStockDetail"];
                };
            };
            /** @description Invalid variant id. */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["BackendErrorResponse"];
                };
            };
            /** @description Operator authentication failed. */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["BackendErrorResponse"];
                };
            };
            /** @description Variant not found. */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["BackendErrorResponse"];
                };
            };
            /** @description Operator authentication is temporarily unavailable. */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["BackendErrorResponse"];
                };
            };
        };
    };
    recordStockChange: {
        parameters: {
            query?: never;
            header?: {
                "idempotency-key"?: string;
            };
            path: {
                variantId: string;
            };
            cookie?: never;
        };
        requestBody?: {
            content: {
                "application/json": components["schemas"]["InternalStockChangeBody"];
            };
        };
        responses: {
            /** @description Recorded a stock change. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["RecordedStockChangeResponse"];
                };
            };
            /** @description Invalid stock change. */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["BackendErrorResponse"];
                };
            };
            /** @description Operator authentication failed. */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["BackendErrorResponse"];
                };
            };
            /** @description Variant not found. */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["BackendErrorResponse"];
                };
            };
            /** @description The stock request key conflicts with another operation or is required. */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["BackendErrorResponse"];
                };
            };
            /** @description Operator authentication is temporarily unavailable. */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["BackendErrorResponse"];
                };
            };
        };
    };
    recordStockCount: {
        parameters: {
            query?: never;
            header?: {
                "idempotency-key"?: string;
            };
            path: {
                variantId: string;
            };
            cookie?: never;
        };
        requestBody?: {
            content: {
                "application/json": components["schemas"]["InternalStockCountBody"];
            };
        };
        responses: {
            /** @description Recorded a stock count. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["RecordedStockCountResponse"];
                };
            };
            /** @description Invalid stock count. */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["BackendErrorResponse"];
                };
            };
            /** @description Operator authentication failed. */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["BackendErrorResponse"];
                };
            };
            /** @description Variant not found. */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["BackendErrorResponse"];
                };
            };
            /** @description Stock changed since the recount began. */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["BackendErrorResponse"];
                };
            };
            /** @description Operator authentication is temporarily unavailable. */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["BackendErrorResponse"];
                };
            };
        };
    };
    readVariantStockHistory: {
        parameters: {
            query?: {
                limit?: number;
            };
            header?: never;
            path: {
                variantId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Recent stock history for a variant. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["InternalStockHistoryResponse"];
                };
            };
            /** @description Invalid variant id. */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["BackendErrorResponse"];
                };
            };
            /** @description Operator authentication failed. */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["BackendErrorResponse"];
                };
            };
            /** @description Variant not found. */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["BackendErrorResponse"];
                };
            };
            /** @description Operator authentication is temporarily unavailable. */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["BackendErrorResponse"];
                };
            };
        };
    };
    setShowLowStock: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                variantId: string;
            };
            cookie?: never;
        };
        requestBody?: {
            content: {
                "application/json": components["schemas"]["SetShowLowStockBody"];
            };
        };
        responses: {
            /** @description Updated whether shoppers see copies left. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["InternalStockDetail"];
                };
            };
            /** @description Invalid copies-left setting. */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["BackendErrorResponse"];
                };
            };
            /** @description Operator authentication failed. */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["BackendErrorResponse"];
                };
            };
            /** @description Variant not found. */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["BackendErrorResponse"];
                };
            };
            /** @description Stock changed since the current revision was read. */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["BackendErrorResponse"];
                };
            };
            /** @description Operator authentication is temporarily unavailable. */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["BackendErrorResponse"];
                };
            };
        };
    };
    setStockPreorder: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                variantId: string;
            };
            cookie?: never;
        };
        requestBody?: {
            content: {
                "application/json": components["schemas"]["SetStockPreorderBody"];
            };
        };
        responses: {
            /** @description Updated the pre-order. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["InternalStockDetail"];
                };
            };
            /** @description Invalid ship estimate. */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["BackendErrorResponse"];
                };
            };
            /** @description Operator authentication failed. */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["BackendErrorResponse"];
                };
            };
            /** @description Variant not found. */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["BackendErrorResponse"];
                };
            };
            /** @description Stock changed since the current revision was read. */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["BackendErrorResponse"];
                };
            };
            /** @description Operator authentication is temporarily unavailable. */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["BackendErrorResponse"];
                };
            };
        };
    };
    setZeroStockState: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                variantId: string;
            };
            cookie?: never;
        };
        requestBody?: {
            content: {
                "application/json": components["schemas"]["SetZeroStockStateBody"];
            };
        };
        responses: {
            /** @description Updated what shoppers see once the item sells out online. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["InternalStockDetail"];
                };
            };
            /** @description Invalid zero-stock state or expected month. */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["BackendErrorResponse"];
                };
            };
            /** @description Operator authentication failed. */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["BackendErrorResponse"];
                };
            };
            /** @description Variant not found. */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["BackendErrorResponse"];
                };
            };
            /** @description Stock changed since the current revision was read. */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["BackendErrorResponse"];
                };
            };
            /** @description Operator authentication is temporarily unavailable. */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["BackendErrorResponse"];
                };
            };
        };
    };
}

