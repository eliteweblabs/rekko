/**
 * Crater custom API client (eliteweblabs/crater → routes/api-custom.php).
 *
 * The custom routes are mounted under `/api/custom/*` and authenticated with
 * the `X-Crater-Api-Token` header (matches Crater's CRATER_API_TOKEN env).
 * Prices are sent in whole-dollar units; Crater stores cents internally.
 */