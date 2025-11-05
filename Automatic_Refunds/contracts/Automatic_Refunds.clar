;; Automatic Refunds Smart Contract
;; Uses a counter-based approach with manual timestamp updates

;; Constants
(define-constant contract-owner tx-sender)
(define-constant err-owner-only (err u100))
(define-constant err-not-found (err u101))
(define-constant err-already-refunded (err u102))
(define-constant err-not-eligible (err u103))
(define-constant err-insufficient-balance (err u104))
(define-constant err-transfer-failed (err u105))
(define-constant err-invalid-amount (err u106))
(define-constant err-invalid-timestamp (err u107))

;; Data Variables
(define-data-var refund-window uint u86400) ;; 24 hours in seconds (default)
(define-data-var current-timestamp uint u0) ;; Manually updated timestamp

;; Data Maps
(define-map purchases
    { buyer: principal, purchase-id: uint }
    {
        amount: uint,
        timestamp: uint,
        refunded: bool,
        reason: (string-ascii 100)
    }
)

(define-map purchase-counter
    { buyer: principal }
    { count: uint }
)

;; Private Functions
(define-private (get-purchase-count (buyer principal))
    (default-to u0 
        (get count (map-get? purchase-counter { buyer: buyer }))
    )
)

;; Public Functions

;; Update current timestamp (should be called by oracle or cron job)
(define-public (update-timestamp (new-timestamp uint))
    (begin
        (asserts! (is-eq tx-sender contract-owner) err-owner-only)
        (asserts! (>= new-timestamp (var-get current-timestamp)) err-invalid-timestamp)
        (var-set current-timestamp new-timestamp)
        (ok true)
    )
)

;; Create a new purchase record
(define-public (create-purchase (amount uint) (reason (string-ascii 100)))
    (let
        (
            (buyer tx-sender)
            (current-count (get-purchase-count buyer))
            (new-purchase-id (+ current-count u1))
            (current-time (var-get current-timestamp))
        )
        (asserts! (> amount u0) err-invalid-amount)
        
        ;; Record the purchase
        (map-set purchases
            { buyer: buyer, purchase-id: new-purchase-id }
            {
                amount: amount,
                timestamp: current-time,
                refunded: false,
                reason: reason
            }
        )
        
        ;; Update purchase counter
        (map-set purchase-counter
            { buyer: buyer }
            { count: new-purchase-id }
        )
        
        (ok new-purchase-id)
    )
)

;; Request refund for a purchase
(define-public (request-refund (purchase-id uint))
    (let
        (
            (buyer tx-sender)
            (purchase (unwrap! 
                (map-get? purchases { buyer: buyer, purchase-id: purchase-id })
                err-not-found
            ))
            (current-time (var-get current-timestamp))
            (elapsed-time (- current-time (get timestamp purchase)))
        )
        ;; Check if already refunded
        (asserts! (not (get refunded purchase)) err-already-refunded)
        
        ;; Check if within refund window
        (asserts! (<= elapsed-time (var-get refund-window)) err-not-eligible)
        
        ;; Check contract has sufficient balance
        (asserts! 
            (>= (stx-get-balance (as-contract tx-sender)) (get amount purchase))
            err-insufficient-balance
        )
        
        ;; Process refund
        (match (as-contract (stx-transfer? (get amount purchase) tx-sender buyer))
            success (begin
                ;; Mark as refunded
                (map-set purchases
                    { buyer: buyer, purchase-id: purchase-id }
                    (merge purchase { refunded: true })
                )
                (ok true)
            )
            error err-transfer-failed
        )
    )
)

;; Deposit funds to contract (for refund pool)
(define-public (deposit-funds (amount uint))
    (begin
        (asserts! (> amount u0) err-invalid-amount)
        (stx-transfer? amount tx-sender (as-contract tx-sender))
    )
)

;; Check if purchase is eligible for refund
(define-read-only (is-refund-eligible (buyer principal) (purchase-id uint))
    (match (map-get? purchases { buyer: buyer, purchase-id: purchase-id })
        purchase
            (let
                (
                    (current-time (var-get current-timestamp))
                    (elapsed-time (- current-time (get timestamp purchase)))
                )
                (ok (and 
                    (not (get refunded purchase))
                    (<= elapsed-time (var-get refund-window))
                ))
            )
        (ok false)
    )
)

;; Get purchase details
(define-read-only (get-purchase (buyer principal) (purchase-id uint))
    (ok (map-get? purchases { buyer: buyer, purchase-id: purchase-id }))
)

;; Get time remaining for refund eligibility
(define-read-only (get-time-remaining (buyer principal) (purchase-id uint))
    (match (map-get? purchases { buyer: buyer, purchase-id: purchase-id })
        purchase
            (let
                (
                    (current-time (var-get current-timestamp))
                    (elapsed-time (- current-time (get timestamp purchase)))
                    (refund-window-value (var-get refund-window))
                )
                (if (<= elapsed-time refund-window-value)
                    (ok (- refund-window-value elapsed-time))
                    (ok u0)
                )
            )
        err-not-found
    )
)

;; Get current timestamp
(define-read-only (get-current-timestamp)
    (ok (var-get current-timestamp))
)

;; Admin: Update refund window
(define-public (set-refund-window (new-window uint))
    (begin
        (asserts! (is-eq tx-sender contract-owner) err-owner-only)
        (var-set refund-window new-window)
        (ok true)
    )
)

;; Admin: Get contract balance
(define-read-only (get-contract-balance)
    (ok (stx-get-balance (as-contract tx-sender)))
)

;; Admin: Emergency withdraw (only owner)
(define-public (emergency-withdraw (amount uint))
    (begin
        (asserts! (is-eq tx-sender contract-owner) err-owner-only)
        (as-contract (stx-transfer? amount tx-sender contract-owner))
    )
)

;; Get current refund window setting
(define-read-only (get-refund-window)
    (ok (var-get refund-window))
)