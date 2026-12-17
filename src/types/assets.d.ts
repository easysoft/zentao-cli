// The standalone browser pages inline these assets via Bun's text loader.
declare module '*.css' {
    const text: string;
    export default text;
}

declare module '*.svg' {
    const text: string;
    export default text;
}
