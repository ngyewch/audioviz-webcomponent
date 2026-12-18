import {css, html, LitElement, PropertyValues, TemplateResult} from 'lit';
import {customElement, property, query} from 'lit/decorators.js';
import throttle from 'throttleit';
import {Color} from 'viridis';

import {defaultColors} from './colors.js';
import {AnalyzedData, GetAnalyzedDataFunction, VisualizationMode} from './types.js';

const minColors = 8;

/**
 * Audio visualization web component.
 */
@customElement('audio-viz')
export class AudioVizElement extends LitElement {
    public static styles = css`
        :host {
            display: block;
        }

        .container, #canvas {
            width: 100%;
            height: 100%;
        }
    `;

    @property({type: Number})
    public mode: VisualizationMode = VisualizationMode.Waveform;

    @property({type: Array})
    public colors: string[] | null | undefined = undefined;

    @property({type: Number})
    public minDb: number = -120;

    @property({type: Number})
    public maxDb: number = 0;

    @property({type: Function})
    public getAnalyzedData: GetAnalyzedDataFunction | null | undefined = undefined;

    @query('#canvas')
    private _canvasElement!: HTMLCanvasElement;

    private _resizeObserver: ResizeObserver | undefined;
    private _modeChanged: boolean = false;
    private _sizeChanged: boolean = false;
    private _width: number = 0;
    private _height: number = 0;
    private _animationFrameHandle: number | undefined = undefined;

    private readonly _requestAnimationFrameCallback: FrameRequestCallback;
    private readonly _throttledResize: () => void;

    private _firstUpdateCompleted: boolean = false;
    private _colors: Color[] | undefined = undefined;

    constructor() {
        super();

        this._requestAnimationFrameCallback = this.updateAnimationFrame.bind(this);
        this._throttledResize = throttle(this.resize.bind(this), 100);
    }

    connectedCallback(): void {
        super.connectedCallback();
        this._resizeObserver = new ResizeObserver(_entries => {
            if (this._canvasElement) {
                if ((this._width !== this._canvasElement.clientWidth) || (this._height !== this._canvasElement.clientHeight)) {
                    this._sizeChanged = true;
                    this._width = this._canvasElement.clientWidth;
                    this._height = this._canvasElement.clientHeight;
                }
            }
        })
        this._resizeObserver.observe(this);
        this._animationFrameHandle = requestAnimationFrame(this._requestAnimationFrameCallback);
    }

    disconnectedCallback(): void {
        this._resizeObserver?.disconnect();
        if (this._animationFrameHandle !== undefined) {
            cancelAnimationFrame(this._animationFrameHandle);
        }
        super.disconnectedCallback();
    }

    protected shouldUpdate(changedProperties: PropertyValues): boolean {
        if ((this.colors !== undefined) && (this.colors !== null) && (this.colors.length >= minColors)) {
            const newColors: Color[] = [];
            for (const color of this.colors) {
                newColors.push(Color.hex(color));
            }
            this._colors = newColors;
        } else {
            this._colors = defaultColors;
        }
        if ((changedProperties.get('mode') !== undefined) && (changedProperties.get('mode') !== null)) {
            this._modeChanged = true;
        }
        return !this._firstUpdateCompleted;
    }

    protected render(): TemplateResult {
        return html`
            <div class="container">
                <canvas id="canvas"></canvas>
            </div>
        `;
    }

    protected firstUpdated(_changedProperties: PropertyValues) {
        super.firstUpdated(_changedProperties);
        this._firstUpdateCompleted = true
    }

    private updateAnimationFrame(_t: DOMHighResTimeStamp): void {
        this._animationFrameHandle = requestAnimationFrame(this._requestAnimationFrameCallback);

        this._throttledResize();

        if (this._canvasElement === undefined) {
            return;
        }

        const drawContext = this._canvasElement.getContext('2d');
        if ((drawContext === undefined) || (drawContext === null)) {
            return;
        }
        if (this._modeChanged) {
            drawContext.clearRect(0, 0, drawContext.canvas.width, drawContext.canvas.height);
            this._modeChanged = false;
        }

        const analyzedData = (this.getAnalyzedData !== undefined) && (this.getAnalyzedData !== null) ? this.getAnalyzedData() : undefined;
        if (analyzedData !== undefined) {
            switch (this.mode) {
                case VisualizationMode.Waveform:
                case VisualizationMode.Waveform.valueOf():
                    this.updateWaveform(drawContext, analyzedData);
                    break;
                case VisualizationMode.Spectrogram:
                case VisualizationMode.Spectrogram.valueOf():
                    this.updateSpectrogram(drawContext, analyzedData);
                    break;
            }
        }
    }

    private updateWaveform(drawContext: CanvasRenderingContext2D, analyzedData: AnalyzedData): void {
        drawContext.drawImage(drawContext.canvas, -1, 0);
        const width = drawContext.canvas.width;
        this.drawWaveform(drawContext, [analyzedData], width - 1);
    }

    private drawWaveform(drawContext: CanvasRenderingContext2D, analyzedDataList: AnalyzedData[], x: number): void {
        const height = drawContext.canvas.height;

        drawContext.fillStyle = 'black';
        drawContext.fillRect(x, 0, analyzedDataList.length, height);

        drawContext.strokeStyle = 'white';
        drawContext.lineWidth = 1;
        for (const [i, analyzedData] of analyzedDataList.entries()) {
            const top = (1 - ((analyzedData.maxValue + 1) / 2)) * (height - 1);
            const bottom = (1 - ((analyzedData.minValue + 1) / 2)) * (height - 1);

            drawContext.beginPath();
            drawContext.moveTo(x + i, top);
            drawContext.lineTo(x + i, bottom);
            drawContext.stroke();
        }
    }

    private updateSpectrogram(drawContext: CanvasRenderingContext2D, analyzedData: AnalyzedData): void {
        if (this._colors === undefined) {
            return
        }
        drawContext.drawImage(drawContext.canvas, -1, 0);
        const width = drawContext.canvas.width;
        this.drawSpectrogram(drawContext, analyzedData, width - 1);
    }

    private drawSpectrogram(drawContext: CanvasRenderingContext2D, analyzedData: AnalyzedData, x: number): void {
        if (this._colors === undefined) {
            return
        }
        const height = drawContext.canvas.height;
        const dbRange = this.maxDb - this.minDb;
        const imageData = drawContext.createImageData(1, analyzedData.frequencyData.length);
        let actualMinDb = NaN;
        let actualMaxDb = NaN;
        for (let i = 0; i < analyzedData.frequencyData.length; i++) {
            const y = (analyzedData.frequencyData.length - 1) - i;
            const offset = y * 4;
            const value = analyzedData.frequencyData[i];
            if (isNaN(actualMinDb) || (value < actualMinDb)) {
                actualMinDb = value;
            }
            if (isNaN(actualMaxDb) || (value > actualMaxDb)) {
                actualMaxDb = value;
            }
            let normalizedValue = (value - this.minDb) / dbRange;
            if (normalizedValue < 0) {
                normalizedValue = 0;
            }
            if (normalizedValue > 1) {
                normalizedValue = 1;
            }
            const colorIndex = Math.round(normalizedValue * (this._colors.length - 1));
            const color = this._colors[colorIndex];
            imageData.data[offset] = color.red;
            imageData.data[offset + 1] = color.green;
            imageData.data[offset + 2] = color.blue;
            imageData.data[offset + 3] = (color.alpha / 100) * 255;
        }
        if (height === imageData.height) {
            drawContext.putImageData(imageData, x, 0);
        } else {
            const offscreenCanvas = document.createElement('canvas');
            offscreenCanvas.width = imageData.width;
            offscreenCanvas.height = imageData.height;
            const offscreenCtx = offscreenCanvas.getContext('2d');
            if (offscreenCtx !== null) {
                offscreenCtx.putImageData(imageData, 0, 0);
                drawContext.drawImage(offscreenCanvas, x, 0, 1, height);
            }
        }
    }

    private resize(): void {
        if (!this._sizeChanged) {
            return;
        }
        this._canvasElement.width = this._width;
        this._canvasElement.height = this._height;
        this._sizeChanged = false;
    }
}
