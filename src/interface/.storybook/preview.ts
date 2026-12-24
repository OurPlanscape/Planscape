import { applicationConfig, type Preview } from '@storybook/angular';
import { MAT_ICON_DEFAULT_OPTIONS } from '@angular/material/icon';
import { setCompodocJson } from '@storybook/addon-docs/angular';
import docJson from '../src/styleguide/generated/documentation.json';

setCompodocJson(docJson);

const preview: Preview = {
  decorators: [
    applicationConfig({
      providers: [
        {
          provide: MAT_ICON_DEFAULT_OPTIONS,
          useValue: { fontSet: 'material-symbols-outlined' },
        },
      ],
    }),
  ],
  parameters: {
    controls: {
      matchers: {
        color: /(background|color)$/i,
        date: /Date$/i,
      },
    },
  },
};

export default preview;
