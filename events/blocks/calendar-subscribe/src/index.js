import "./index.scss"
import { __ } from '@wordpress/i18n';
import apiFetch from '@wordpress/api-fetch';
import { useState, useEffect } from '@wordpress/element';
import { InspectorControls, InnerBlocks, useBlockProps, useInnerBlocksProps } from '@wordpress/block-editor';
import { PanelBody, TextControl, SelectControl, FormTokenField, Spinner, Notice } from '@wordpress/components';

const TRIGGER = '#agenda-abonneren';

// Starting content of a new block: plain core blocks, so editors restyle and rewrite it freely.
// A block saved before the promo existed keeps its old heading and description.
const template = ({ heading, description }) => [
    ['core/group', {
        tagName: 'section',
        className: 'soli-cal-subscribe__promo',
        backgroundColor: 'cream',
        layout: { type: 'constrained' },
        style: { spacing: { padding: { top: 'var:preset|spacing|50', bottom: 'var:preset|spacing|50', left: 'var:preset|spacing|40', right: 'var:preset|spacing|40' } } },
    }, [
        ['core/columns', { verticalAlignment: 'center' }, [
            ['core/column', { verticalAlignment: 'center', width: '60%' }, [
                ['core/paragraph', { className: 'soli-eyebrow', content: __('Never miss a concert again', 'soli-event') }],
                ['core/heading', { level: 2, content: heading || __('Soli in your own calendar', 'soli-event') }],
                ['core/paragraph', { content: description || __('Choose what you want to follow: concerts, rehearsals or just your own orchestra. Your calendar app then keeps everything up to date. If a date or time changes, you see it straight away.', 'soli-event') }],
                ['core/buttons', {}, [
                    ['core/button', { text: __('Add to my calendar', 'soli-event'), url: TRIGGER }],
                ]],
            ]],
            ['core/column', { verticalAlignment: 'center', width: '40%' }, [
                ['core/list', { className: 'soli-cal-subscribe__benefits' }, [
                    ['core/list-item', { content: __('Always the latest dates and times', 'soli-event') }],
                    ['core/list-item', { content: __('Works with iPhone, Android, Google and Outlook', 'soli-event') }],
                    ['core/list-item', { content: __('Free, no account needed', 'soli-event') }],
                    ['core/list-item', { content: __('Set up in three steps', 'soli-event') }],
                ]],
            ]],
        ]],
    ]],
];

wp.blocks.registerBlockType("soli/calendar-subscribe", {
    apiVersion: 3,
    title: __("Calendar subscribe", "soli-event"),
    description: __("Promo section with a button that opens a step-by-step dialog to subscribe to the agenda.", "soli-event"),
    icon: "calendar-alt",
    category: "soli",
    supports: {
        align: ["wide", "full"],
        html: false,
        spacing: { margin: true },
    },
    attributes: {
        heading: { type: 'string', default: '' },
        description: { type: 'string', default: '' },
        dialogTitle: { type: 'string', default: '' },
        defaultKind: { type: 'string', default: '' },
        defaultConcerts: { type: 'boolean', default: false },
        defaultCategories: { type: 'array', default: [], items: { type: 'string' } },
    },
    edit: EditComponent,
    save: () => <InnerBlocks.Content />,
})

function EditComponent({ attributes, setAttributes }) {
    const blockProps = useBlockProps({ className: 'soli-cal-subscribe' });
    const innerBlocksProps = useInnerBlocksProps({}, { template: template(attributes) });
    const { dialogTitle, defaultKind, defaultConcerts, defaultCategories } = attributes;
    const kind = defaultKind || (defaultConcerts ? 'concerts' : '');

    const [categories, setCategories] = useState(null);

    useEffect(() => {
        let active = true;
        apiFetch({ path: '/soli_event/v1/feed-categories' })
            .then((data) => { if (active) setCategories(Array.isArray(data) ? data : []); })
            .catch(() => { if (active) setCategories([]); });
        return () => { active = false; };
    }, []);

    // FormTokenField works with display names; the attribute stores slugs.
    const slugToName = (slug) => {
        const cat = (categories || []).find((c) => c.slug === slug);
        return cat ? cat.name : slug;
    };
    const onChangeCategories = (tokens) => {
        const slugs = tokens
            .map((token) => {
                const value = typeof token === 'string' ? token : token.value;
                const cat = (categories || []).find((c) => c.name === value || c.slug === value);
                return cat ? cat.slug : null;
            })
            .filter(Boolean);
        setAttributes({ defaultCategories: [...new Set(slugs)] });
    };

    return (
        <div {...blockProps}>
            <InspectorControls>
                <PanelBody title={__("Dialog", "soli-event")} initialOpen={true}>
                    <Notice status="info" isDismissible={false}>
                        {__("Every button or link pointing to #agenda-abonneren opens the dialog. Share soli.nl/agenda/#agenda-abonneren to open it straight away.", "soli-event")}
                    </Notice>
                    <TextControl
                        label={__("Dialog title", "soli-event")}
                        value={dialogTitle}
                        placeholder={__("Soli in your calendar", "soli-event")}
                        onChange={(value) => setAttributes({ dialogTitle: value })}
                        __nextHasNoMarginBottom
                    />
                </PanelBody>
                <PanelBody title={__("Default selection", "soli-event")} initialOpen={true}>
                    <p className="soli-cal-subscribe-help">
                        {__("These options are pre-selected when a visitor opens the dialog. They can still change them.", "soli-event")}
                    </p>
                    <SelectControl
                        label={__("What", "soli-event")}
                        value={kind}
                        options={[
                            { value: '', label: __("Everything", "soli-event") },
                            { value: 'concerts', label: __("Concerts", "soli-event") },
                            { value: 'rehearsals', label: __("Rehearsals", "soli-event") },
                        ]}
                        onChange={(value) => setAttributes({ defaultKind: value, defaultConcerts: false })}
                        __nextHasNoMarginBottom
                    />
                    {categories === null && <Spinner />}
                    {categories !== null && categories.length > 0 && (
                        <FormTokenField
                            label={__("Orchestras and groups", "soli-event")}
                            value={defaultCategories.map(slugToName)}
                            suggestions={categories.map((cat) => cat.name)}
                            onChange={onChangeCategories}
                            __experimentalExpandOnFocus
                            __experimentalShowHowTo={false}
                            __nextHasNoMarginBottom
                        />
                    )}
                </PanelBody>
            </InspectorControls>

            <div {...innerBlocksProps} />
            <p className="soli-cal-subscribe__editor-hint">
                {__("Subscribe dialog: opens from links to #agenda-abonneren (3 steps: what, which orchestras, how).", "soli-event")}
            </p>
        </div>
    )
}
