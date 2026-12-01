export function Brand({ width = 124 }: { width?: number }) {
    return (
        <span className="brand">
            <img src="/brand/forvis-mazars-logo.png" alt="Forvis Mazars" width={width}
                style={{ height: 'auto', display: 'block' }} />
        </span>
    );
}