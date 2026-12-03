import "./list-view.scss";
import {useState, useEffect} from '@wordpress/element';
import EventsProvider from "../events-provider/events-provider";
import EventListItem from "../event-list-item/event-list-item";
import PaginationNav from "../nav/pagination-nav";

export default function ListView({eventsPerPage, showNavigation, onlyConcerts}) {
    const [events, setEvents] = useState();
    const [currentPage, setCurrentPage] = useState(1);
    const [totalPages, setTotalPages] = useState(10);

    // Toggling the filter can shrink the list below the current page.
    useEffect(() => setCurrentPage(1), [onlyConcerts]);

    return (<div className="soli-block-event-list">
        <EventsProvider
            setEvents={(newEvents) => setEvents(newEvents)}
            eventsPerPage={eventsPerPage}
            onlyConcerts={onlyConcerts}
            currentPage={currentPage}
            setTotalPages={setTotalPages}
        >
            <ol className="soli-event-list">
                {events && events.map((event, i) => {
                    return (
                        <EventListItem
                            key={i}
                            event={event}
                        />
                    )
                })}
            </ol>
            {showNavigation &&
                <PaginationNav
                    currentPage={currentPage}
                    totalPages={totalPages}
                    setCurrentPage={setCurrentPage}
                />
            }
        </EventsProvider>
    </div>)
}
