import "./index.scss"
import { __ } from '@wordpress/i18n';
import ListView from "./components/list-view/list-view"
import { InspectorControls, useBlockProps } from '@wordpress/block-editor';
import { PanelBody, RangeControl, ToggleControl } from '@wordpress/components';

wp.blocks.registerBlockType("soli/event-view-list", {
    apiVersion: 3,
    title: __("Event View List", "soli-event"),
    icon: "list-view",
    category: "soli",
    edit: EditComponent,
    attributes: {
        events_per_page: {
            type: 'number',
            default: 3,
        },
        show_navigation: {
            type: 'boolean',
            default: false,
        },
        only_concerts: {
            type: 'boolean',
            default: false,
        },
    }
})

function EditComponent({ attributes, setAttributes }) {
    const blockProps = useBlockProps();
    const { events_per_page, show_navigation, only_concerts } = attributes;

    return (
        <div {...blockProps}>
            <InspectorControls>
                <PanelBody title={__("Settings", "soli-event")} initialOpen={true}>
                    <RangeControl
                        label={__("Events Per Page", "soli-event")}
                        value={events_per_page}
                        onChange={(value) => setAttributes({ events_per_page: value })}
                        min={1}
                        max={20}
                    />
                    <ToggleControl
                        label={__("Show Navigation", "soli-event")}
                        checked={!!show_navigation}
                        onChange={(value) => setAttributes({ show_navigation: value })}
                    />
                    <ToggleControl
                        label={__("Only show concerts", "soli-event")}
                        checked={!!only_concerts}
                        onChange={(value) => setAttributes({ only_concerts: value })}
                    />
                </PanelBody>

            </InspectorControls>

            <ListView eventsPerPage={events_per_page} showNavigation={show_navigation} onlyConcerts={only_concerts} />
        </div>
    )
}

