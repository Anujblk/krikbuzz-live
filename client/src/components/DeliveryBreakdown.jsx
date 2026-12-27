export default function DeliveryBreakdown({ deliveryBreakdown, deliveryWidth }) {
  return (
    <section
      className="delivery-breakdown"
      aria-labelledby="delivery-breakdown-heading"
    >
      <div className="delivery-breakdown-header">
        <h3 id="delivery-breakdown-heading">Delivery Breakdown</h3>
        <span className="delivery-total">
          {deliveryBreakdown.total} total
        </span>
      </div>

      <div
        className="delivery-breakdown-bar"
        role="img"
        aria-label={
          `${deliveryBreakdown.total} total deliveries: ` +
          `${deliveryBreakdown.legal} legal, ` +
          `${deliveryBreakdown.wides} wides, ` +
          `${deliveryBreakdown.noBalls} no-balls`
        }
      >
        <span
          className="delivery-segment delivery-segment-legal"
          style={{ width: deliveryWidth(deliveryBreakdown.legal) }}
        />
        <span
          className="delivery-segment delivery-segment-wide"
          style={{ width: deliveryWidth(deliveryBreakdown.wides) }}
        />
        <span
          className="delivery-segment delivery-segment-no-ball"
          style={{ width: deliveryWidth(deliveryBreakdown.noBalls) }}
        />
      </div>

      <ul className="delivery-breakdown-legend">
        <li>
          <span className="delivery-legend-indicator delivery-segment-legal" />
          <span>Legal</span>
          <strong>{deliveryBreakdown.legal}</strong>
        </li>
        <li>
          <span className="delivery-legend-indicator delivery-segment-wide" />
          <span>Wides</span>
          <strong>{deliveryBreakdown.wides}</strong>
        </li>
        <li>
          <span className="delivery-legend-indicator delivery-segment-no-ball" />
          <span>No-balls</span>
          <strong>{deliveryBreakdown.noBalls}</strong>
        </li>
      </ul>
    </section>
  );
}
