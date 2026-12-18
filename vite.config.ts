import {defineConfig} from 'vite';

export default defineConfig({
    build: {
        minify: true,
        sourcemap: true,
        lib: {
            entry: './src/index.ts',
            name: 'audioviz-webcomponent',
            formats: ['es'],
        },
    },
});
